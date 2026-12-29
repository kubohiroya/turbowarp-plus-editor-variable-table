// SPDX-License-Identifier: MPL-2.0
/** The content of one variable's tab: the list as a table or a tree. The host owns the list and applies each change. */
import * as React from 'react';
import {useReactTable, getCoreRowModel, getSortedRowModel, getFilteredRowModel, type ColumnDef, type SortingState} from '@tanstack/react-table';
import {useVirtualizer} from '@tanstack/react-virtual';
import * as m from './model.ts';
import {labels, type Labels} from './labels.ts';
import type {Decoded, Json, JsonType, ListItem, Path, Schema, Splice, Storage} from './model.ts';

export interface DeclarationMaker {
    /** The sprite whose code gets the block. Undefined for the stage. */
    readonly sprite?: string;
    /** Whether the project gets the extension with the block as well. */
    readonly addsExtension: boolean;
    readonly busy: boolean;
    make(schema: Schema): void;
}
export interface StorageSwitcher {
    /** What the project says. Undefined when it says nothing. */
    readonly said?: Storage['id'];
    /** The sprite whose code gets the block. Undefined for the stage. */
    readonly sprite?: string;
    /** Whether that code already has a block that says how the list is held. */
    readonly hasBlock: boolean;
    readonly addsExtension: boolean;
    readonly busy: boolean;
    switchTo(to: Storage['id'], done: () => void): void;
}
/** JSON text is what a project without the block means, so no block is made to say it. */
export const needsBlock = (said: Storage['id'] | undefined, to: Storage['id']) => said !== to && !(said === undefined && to === 'json-text');
export interface ListEditorProps {
    name: string;
    items: readonly ListItem[];
    storage: Storage;
    /** The declared schema of one item. Without it the types come from the items. */
    schema?: Schema;
    /** What the project declares, by name or as JSON text, and why it gives no schema. */
    declaration?: {readonly text: string; readonly problem?: string};
    /** Declares the type guessed from the items. Without it the type is only shown. */
    maker?: DeclarationMaker;
    /** Changes how the list holds objects and arrays. Without it that is not shown. */
    switcher?: StorageSwitcher;
    /** Apply a change to the list as it is now. False when the items it replaces are no longer there. */
    onSplice(splice: Splice): boolean;
    onUndo?(): void;
    onRedo?(): void;
    japanese?: boolean;
}
const Text = React.createContext<Labels>(labels(true));
const useText = () => React.useContext(Text);
type Row = {index: number; item: Decoded};
type Edit = {index: number; path: Path; before: Json | undefined; raw: ListItem; count: number; text: string; type: JsonType | 'missing'; error?: string;
    /** The declared values to choose from, the one chosen, and the one the cell had. Without it the value is typed in. */
    menu?: {choices: m.Choice[]; current: number; chosen: number}};

const rowHeight = 40;
const width = (text: string) => [...text].reduce((sum, char) => sum + (char > '\u00ff' ? 14 : 8), 0);
const pathId = (path: Path) => JSON.stringify(path);
const show = (value: Json) => typeof value === 'string' ? value : JSON.stringify(value);

function Value({value}: {value: Json | undefined}) {
    const t = useText();
    if (value === undefined) return <span className="v missing">—</span>;
    if (value === null) return <span className="v null">null</span>;
    if (value === '') return <span className="v null">{t.emptyText}</span>;
    if (typeof value === 'object') {
        return <span className="v box">{Array.isArray(value) ? `[${value.length}]` : `{${Object.keys(value).length}}`}</span>;
    }
    return <span className={'v ' + typeof value}>{String(value)}</span>;
}

const rank = (value: Json | undefined) => ['number', 'string', 'boolean', 'array', 'object', 'null'].indexOf(m.typeOf(value!));
const compare = (a: Json, b: Json) => rank(a) - rank(b) ||
    (typeof a === 'string' ? a.localeCompare(b as string, 'ja', {numeric: true}) :
        m.isContainer(a) ? show(a).length - show(b).length : Number(a) - Number(b));

/** Edits of one value. Kept outside the cell, so the draft stays while the project changes the rows around it. */
function useEditing({items, storage, onSplice}: ListEditorProps, t: Labels) {
    const [edit, setEdit] = React.useState<Edit | null>(null);
    const now = React.useRef(items);
    now.current = items;
    const read = (index: number, path: Path) => {
        const raw = now.current[index];
        const item = raw === undefined ? undefined : storage.decode(raw);
        return !item ? undefined : item.ok ? m.getAt(item.value, path) : item.text;
    };
    const write = (index: number, path: Path, next: Json | undefined) => {
        const raw = now.current[index];
        const item = storage.decode(raw);
        const value = m.setAt(item.ok ? item.value : item.text, path, next);
        return onSplice({index, removed: [raw], inserted: [storage.encode(value, raw)]});
    };
    const start = (index: number, path: Path, schema?: Schema) => {
        const before = read(index, path);
        const [type] = m.schemaTypes(m.schemaAt(schema, path));
        const item = storage.decode(now.current[index]);
        const menu = item.ok ? m.choicesAt(item.value, schema, path) : undefined;
        const current = before === undefined ? 'missing' : m.typeOf(before);
        const blank = before === undefined || m.isContainer(before);
        setEdit({index, path, before, raw: now.current[index], count: now.current.length,
            text: blank ? '' : String(before), type: before === undefined && type ? type : current,
            menu: menu && {...menu, chosen: menu.current}});
    };
    const changed = edit && (JSON.stringify(read(edit.index, edit.path)) !== JSON.stringify(edit.before) ||
        (items.length !== edit.count && !storage.same(items[edit.index], edit.raw)));
    /** Returns whether the edit is over. */
    const commit = (force = false) => {
        if (!edit) return true;
        if (edit.index >= now.current.length) { setEdit(null); return true; }
        if (edit.menu) {
            const {choices, current, chosen} = edit.menu;
            const choice = choices[chosen];
            if (chosen === current || choice.kind === 'keep') { setEdit(null); return true; }
            if (changed && !force) return false;
            write(edit.index, edit.path, choice.kind === 'value' ? choice.value : undefined);
            setEdit(null);
            return true;
        }
        const same = edit.type === (edit.before === undefined ? 'missing' : m.typeOf(edit.before)) &&
            (m.isContainer(edit.before) || edit.before === undefined || edit.text === String(edit.before));
        if (same) { setEdit(null); return true; }
        if (changed && !force) return false;
        const next = edit.type === 'missing' ? undefined : m.parseInput(edit.text, edit.type);
        if (next === undefined && edit.type !== 'missing') {
            setEdit({...edit, error: edit.type === 'number' ? t.notNumber : t.notBoolean});
            return false;
        }
        write(edit.index, edit.path, next);
        setEdit(null);
        return true;
    };
    return {edit, setEdit, start, commit, changed: Boolean(changed), current: edit ? read(edit.index, edit.path) : undefined, write};
}
type Editing = ReturnType<typeof useEditing>;

/** The words for one entry. Values that read the same, such as 1 and "1", also say their type. */
function choiceText(t: Labels, choice: m.Choice, choices: readonly m.Choice[], before: Json | undefined) {
    const words = (value: Json) => value === '' ? t.emptyText : show(value);
    if (choice.kind === 'missing') return t.types.missing;
    if (choice.kind === 'keep') return before === undefined ? t.choose : t.notListed(words(before));
    const text = words(choice.value);
    const twice = choices.filter(other => other.kind === 'value' && words(other.value) === text).length > 1;
    return twice ? t.typed(text, t.types[m.typeOf(choice.value)]) : text;
}

function EditBox({editing, label, removable, after}: {editing: Editing; label: string; removable: boolean; after(): void}) {
    const t = useText();
    const {edit, setEdit, commit} = editing;
    const box = React.useRef<HTMLDivElement>(null);
    // Before the next key can arrive: until then it would go to the cell and start the edit again.
    React.useLayoutEffect(() => {
        const input = box.current?.querySelector<HTMLInputElement | HTMLSelectElement>('[data-value]') ?? box.current?.querySelector('select');
        input?.focus();
        if (input instanceof HTMLInputElement) input.select();
    }, [edit?.type, !edit?.menu]);
    if (!edit) return null;
    const {menu} = edit;
    const types: (Edit['type'])[] = ['string', 'number', 'boolean'];
    if (edit.path.length) types.push('null');
    types.push('object', 'array');
    if (removable) types.push('missing');
    return <div className="editbox" ref={box}
        onBlur={event => { if (!box.current?.contains(event.relatedTarget as Node)) commit(); }}
        onKeyDown={event => {
            event.stopPropagation();
            // Enter also accepts a conversion of an input method.
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Escape') { event.preventDefault(); setEdit(null); after(); }
            if (event.key === 'Enter') { event.preventDefault(); if (commit()) after(); }
        }}>
        {menu ? <select data-value className="choice" aria-label={label} value={menu.chosen} onChange={event =>
            setEdit(event.target.value === 'other' ? {...edit, menu: undefined} : {...edit, menu: {...menu, chosen: Number(event.target.value)}})}>
            {menu.choices.map((choice, index) => <option key={index} value={index}>{choiceText(t, choice, menu.choices, edit.before)}</option>)}
            <option value="other">{t.otherValue}</option></select> : <>
        {edit.type === 'boolean' ? <select data-value aria-label={label} value={edit.text}
            onChange={event => setEdit({...edit, text: event.target.value, error: undefined})}>
            <option value="true">true</option><option value="false">false</option></select> :
            ['string', 'number'].includes(edit.type) ? <input data-value aria-label={label} value={edit.text}
                inputMode={edit.type === 'number' ? 'decimal' : 'text'} aria-invalid={Boolean(edit.error)}
                onChange={event => setEdit({...edit, text: event.target.value, error: undefined})} /> :
                <span className="fixed">{edit.type === 'object' ? '{ }' : edit.type === 'array' ? '[ ]' : t.types[edit.type]}</span>}
        <select aria-label={t.type} value={edit.type} onChange={event => {
            const type = event.target.value as Edit['type'];
            const text = type === 'boolean' && !/^(true|false)$/.test(edit.text) ? 'false' : edit.text;
            setEdit({...edit, type, text, error: undefined});
        }}>{types.map(type => <option key={type} value={type}>{t.types[type]}</option>)}</select></>}
        {edit.error && <span className="error" role="alert">{edit.error}</span>}
    </div>;
}

const describe = (t: Labels, misfit: m.Misfit | undefined, value: Json | undefined) =>
    misfit && (misfit === 'type' ? t.mismatch(t.types[m.typeOf(value!)]) : t.misfits[misfit]);

function Conflict({editing}: {editing: Editing}) {
    const t = useText();
    if (!editing.edit || !editing.changed) return null;
    return <div className="conflict" role="alert" onMouseDown={event => event.preventDefault()}>
        <span>{t.changed(editing.edit.index + 1)}<Value value={editing.current} /></span>
        <button type="button" onClick={() => editing.commit(true)}>{t.overwrite}</button>
        <button type="button" onClick={() => editing.setEdit(null)}>{t.keep}</button>
    </div>;
}

function Table({props, rows, kind, keys, schema, editing, selected, select, openTree}: {
    props: ListEditorProps; rows: Row[]; kind: m.Kind; keys: (string | number)[]; schema: Schema; editing: Editing;
    selected: number; select(index: number): void; openTree(index: number, path: Path): void;
}) {
    const t = useText();
    const [sorting, setSorting] = React.useState<SortingState>([]);
    const [filter, setFilter] = React.useState('');
    const [cell, setCell] = React.useState({row: 0, column: 0});
    const scroller = React.useRef<HTMLDivElement>(null);
    const keyId = JSON.stringify([kind, keys]);
    const paths = React.useMemo(() => new Map<string, Path>(kind === 'scalars' ? [['value', []]] : keys.map(key => ['k:' + key, [key]])), [keyId]);
    const valueOf = (item: Decoded, path: Path) => {
        if (!item.ok) return undefined;
        const right = kind === 'scalars' || (Array.isArray(item.value) === (kind === 'matrix' || kind === 'nested') && m.isContainer(item.value));
        return right ? m.getAt(item.value, path) : undefined;
    };
    const columns = React.useMemo<ColumnDef<Row, Json | undefined>[]>(() => [...paths].map(([id, path]) => {
        const header = kind === 'scalars' ? t.value : typeof path[0] === 'number' ? String(path[0] + 1) : String(path[0]);
        const widest = rows.slice(0, 100).reduce((max, {item}) => {
            const value = valueOf(item, path);
            return Math.max(max, value === undefined || m.isContainer(value) ? 0 : value === '' ? 68 : width(String(value)));
        }, width(header) + 22);
        return {id, header, accessorFn: row => valueOf(row.item, path), size: Math.min(280, Math.max(kind === 'matrix' ? 56 : 84, widest + 26)),
            minSize: 48, sortUndefined: 'last' as const,
            sortingFn: (a, b, column) => compare(a.getValue(column) as Json, b.getValue(column) as Json)};
    }), [keyId, t]);
    const table = useReactTable({
        data: rows, columns, state: {sorting, globalFilter: filter}, onSortingChange: setSorting, onGlobalFilterChange: setFilter,
        getRowId: row => String(row.index), columnResizeMode: 'onChange',
        globalFilterFn: (row, _column, text: string) => {
            const {item} = row.original;
            return (item.ok ? show(item.value) : item.text).toLowerCase().includes(text.toLowerCase());
        },
        getColumnCanGlobalFilter: () => true,
        getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel()
    });
    // The rows stay in place while a cell is edited, even when the project changes the values they are sorted by.
    const live = table.getRowModel().rows.map(row => row.original.index);
    const held = React.useRef(live);
    if (!editing.edit) held.current = live;
    const order = held.current.filter(index => index < rows.length);
    const virtual = useVirtualizer({count: order.length, getScrollElement: () => scroller.current, estimateSize: () => rowHeight, overscan: 8});
    const indexWidth = Math.max(44, String(rows.length).length * 9 + 22);
    const heads = table.getFlatHeaders();
    const loose = kind === 'mixed' ? Math.max(360, table.getTotalSize()) : table.getTotalSize();
    const total = indexWidth + loose;
    const focusCell = (row: number, column: number) => {
        const next = {row: Math.max(0, Math.min(order.length - 1, row)), column: Math.max(0, Math.min(heads.length - 1, column))};
        setCell(next);
        if (order[next.row] !== undefined) select(order[next.row]);
        virtual.scrollToIndex(next.row);
        requestAnimationFrame(() => {
            // Another cell may have been opened since. Taking its focus would end that edit.
            if (scroller.current?.querySelector('.editbox')) return;
            scroller.current?.querySelector<HTMLElement>(`[data-cell="${next.row}:${next.column}"]`)?.focus();
        });
    };
    const open = (index: number, path: Path) => {
        if (!editing.commit()) return;
        const value = valueOf(rows[index].item, path);
        if (m.isContainer(value)) openTree(index, path);
        else editing.start(index, path, schema);
    };
    return <>
        <label className="search">{t.filter}<input type="search" value={filter} onChange={event => setFilter(event.target.value)} placeholder={t.filterHint} />
            {filter && <span>{t.found(order.length)}</span>}</label>
        <div className="grid" ref={scroller} role="grid" aria-label={props.name} aria-rowcount={rows.length + 1}>
            <div className="head" role="row" style={{width: total}}>
                <div className="cell num" role="columnheader" style={{width: indexWidth}}>#</div>
                {heads.map(header => {
                    const sorted = header.column.getIsSorted();
                    const name = String(header.column.columnDef.header);
                    return <div key={header.id} className="cell" role="columnheader" style={{width: header.getSize()}}
                        aria-sort={sorted ? sorted === 'asc' ? 'ascending' : 'descending' : 'none'}>
                        <button type="button" title={t.sort(name)} onClick={header.column.getToggleSortingHandler()}>
                            <span>{name}</span>{sorted && <i>{sorted === 'asc' ? '▲' : '▼'}</i>}</button>
                        <span className="resize" onMouseDown={header.getResizeHandler()} onTouchStart={header.getResizeHandler()} />
                    </div>;
                })}
            </div>
            <div style={{height: virtual.getTotalSize(), width: total, position: 'relative'}}>
                {virtual.getVirtualItems().map(({index: place, start}) => {
                    const index = order[place];
                    const {item} = rows[index];
                    const fitsTable = item.ok && (kind === 'scalars' || (m.isContainer(item.value) && Array.isArray(item.value) !== (kind === 'objects' || kind === 'mixed')));
                    const cells: {path: Path; value: Json | undefined; size: number; bad?: string}[] = item.ok && fitsTable ? heads.map(header => {
                        const path = paths.get(header.column.id)!;
                        const value = valueOf(item, path);
                        return {path, value, size: header.getSize(), bad: describe(t, m.misfitAt(item.value, props.schema, path), value)};
                    }) : [{path: [], value: item.ok ? item.value : item.text, size: loose,
                        bad: item.ok ? describe(t, m.misfitAt(item.value, props.schema), item.value) : props.schema && t[item.reason]}];
                    // A limit on the whole row, such as its length, has no cell of its own.
                    const rowMisfit = item.ok && fitsTable && kind !== 'scalars' ? m.misfitAt(item.value, props.schema) : undefined;
                    return <div key={index} role="row" aria-rowindex={index + 2} className={'row' + (index === selected ? ' on' : '')} style={{transform: `translateY(${start}px)`, width: total}}>
                        <div className={'cell num' + (rowMisfit ? ' bad' : '')} role="rowheader" style={{width: indexWidth}}
                            title={item.ok ? describe(t, rowMisfit, item.value) : undefined} onClick={() => select(index)}>{index + 1}</div>
                        {cells.map(({path, value, size, bad}, column) => {
                            const {edit} = editing;
                            const active = edit && edit.index === index && pathId(edit.path) === pathId(path);
                            const label = t.item(index + 1, path.join('.'));
                            return <div key={column} role="gridcell" data-cell={`${place}:${column}`} style={{width: size}}
                                className={'cell' + (active ? ' editing' : '') + (bad ? ' bad' : '') + (fitsTable ? '' : ' whole')}
                                title={bad} aria-invalid={bad ? true : undefined}
                                tabIndex={cell.row === place && cell.column === column ? 0 : -1}
                                onFocus={event => { if (event.target === event.currentTarget) { setCell({row: place, column}); select(index); } }}
                                onClick={() => { if (!active) open(index, path); }}
                                onKeyDown={event => {
                                    const move = ({ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1]} as Record<string, number[]>)[event.key];
                                    if (move) { event.preventDefault(); focusCell(place + move[0], column + move[1]); }
                                    if (event.key === 'Enter' || event.key === 'F2') { event.preventDefault(); open(index, path); }
                                }}>
                                {active ? <EditBox editing={editing} label={label} removable={typeof path[0] === 'string'} after={() => focusCell(place, column)} /> :
                                    <>{!item.ok && <em>{t[item.reason]}</em>}<Value value={value} /></>}
                            </div>;
                        })}
                    </div>;
                })}
            </div>
            {!rows.length && <p className="empty">{t.empty}</p>}
        </div>
    </>;
}

type TreeNode = {index: number; path: Path; key: string; value: Json; level: number; broken?: boolean};
const nodeId = (index: number, path: Path) => pathId([index, ...path]);

function Tree({props, rows, schema, editing, selected, select, open, setOpen}: {
    props: ListEditorProps; rows: Row[]; schema: Schema; editing: Editing; selected: number; select(index: number): void;
    open: ReadonlySet<string>; setOpen(next: ReadonlySet<string>): void;
}) {
    const scroller = React.useRef<HTMLDivElement>(null);
    const t = useText();
    const [adding, setAdding] = React.useState<{id: string; name: string; error?: string} | null>(null);
    // Only what is unfolded becomes a node, so a long list costs its rows and nothing more.
    const nodes = React.useMemo(() => {
        const out: TreeNode[] = [];
        const visit = (index: number, path: Path, key: string, value: Json, level: number, broken?: boolean) => {
            out.push({index, path, key, value, level, broken});
            if (!m.isContainer(value) || !open.has(nodeId(index, path))) return;
            if (Array.isArray(value)) value.forEach((item, at) => visit(index, [...path, at], String(at + 1), item, level + 1));
            else for (const [name, item] of Object.entries(value)) visit(index, [...path, name], name, item, level + 1);
        };
        rows.forEach(({index, item}) => visit(index, [], String(index + 1), item.ok ? item.value : item.text, 0, !item.ok));
        return out;
    }, [rows, open]);
    const virtual = useVirtualizer({count: nodes.length, getScrollElement: () => scroller.current, estimateSize: () => rowHeight, overscan: 8});
    React.useEffect(() => {
        const at = nodes.findIndex(node => node.index === selected);
        if (at > 0) virtual.scrollToIndex(at, {align: 'start'});
    }, []);
    const flip = (id: string) => {
        const next = new Set(open);
        if (!next.delete(id)) next.add(id);
        setOpen(next);
    };
    const add = ({index, path, value}: TreeNode, name?: string) => {
        const key = Array.isArray(value) ? value.length : name!;
        const declared = m.schemaAt(schema, [...path, key]);
        editing.write(index, [...path, key], m.emptyValue(declared));
        setOpen(new Set([...open, nodeId(index, path)]));
        setAdding(null);
    };
    return <div className="grid tree" ref={scroller} role="tree" aria-label={props.name}>
        <div style={{height: virtual.getTotalSize(), position: 'relative'}}>
            {virtual.getVirtualItems().map(({index: place, start}) => {
                const node = nodes[place];
                const id = nodeId(node.index, node.path);
                const box = m.isContainer(node.value);
                const {edit} = editing;
                const active = edit && edit.index === node.index && pathId(edit.path) === pathId(node.path);
                const parent = node.path.length ? node.path[node.path.length - 1] : undefined;
                const {item} = rows[node.index];
                const bad = item.ok ? describe(t, m.misfitAt(item.value, props.schema, node.path), node.value) : undefined;
                return <div key={id} role="treeitem" aria-level={node.level + 1} aria-expanded={box ? open.has(id) : undefined} aria-selected={node.index === selected}
                    className={'node' + (node.index === selected ? ' on' : '')} style={{transform: `translateY(${start}px)`, paddingInlineStart: 6 + node.level * 20}}
                    onClick={() => select(node.index)}>
                    {box ? <button type="button" className="fold" aria-label={t.fold(node.key, open.has(id))} onClick={() => flip(id)}>{open.has(id) ? '▼' : '▶'}</button> : <span className="fold" />}
                    <span className={'key' + (typeof parent === 'string' ? '' : ' at')}>{node.key}</span>
                    {active ? <EditBox editing={editing} label={node.key} removable={typeof parent === 'string'} after={() => undefined} /> :
                        <button type="button" className={'leaf' + (bad ? ' bad' : '')} title={bad} aria-invalid={bad ? true : undefined} onClick={() => { if (!editing.commit()) return; if (box) flip(id); else editing.start(node.index, node.path, schema); }}>
                            {node.broken && <em>{t.syntax}</em>}<Value value={node.value} /></button>}
                    {adding?.id === id ? <form className="addkey" onSubmit={event => {
                        event.preventDefault();
                        if (!adding.name) return setAdding({...adding, error: t.nameNeeded});
                        if (Object.hasOwn(node.value as object, adding.name)) return setAdding({...adding, error: t.nameTaken});
                        add(node, adding.name);
                    }}><input autoFocus aria-label={t.keyName} placeholder={t.keyName} value={adding.name} onChange={event => setAdding({id, name: event.target.value})}
                            onKeyDown={event => { if (event.key === 'Escape') setAdding(null); }} /><button>{t.add}</button>{adding.error && <span className="error" role="alert">{adding.error}</span>}</form> : <>
                        {box && <button type="button" className="tool" title={Array.isArray(node.value) ? t.addElement : t.addKey} aria-label={t.addTo(node.key)}
                            onClick={() => Array.isArray(node.value) ? add(node) : setAdding({id, name: ''})}>＋</button>}
                        {node.path.length > 0 && !active && <button type="button" className="tool" title={t.remove} aria-label={t.removeKey(node.key)}
                            onClick={() => editing.write(node.index, node.path, undefined)}>×</button>}</>}
                </div>;
            })}
        </div>
    </div>;
}

/** Shows what will be made and where, and makes it only after that. */
function Declare({name, maker, guess, readable, unreadable}: {name: string; maker: DeclarationMaker; guess: Schema; readable: number; unreadable: number}) {
    const t = useText();
    // What was shown is what gets made, even when the project changes the items meanwhile.
    const [shown, setShown] = React.useState<{schema: Schema; unreadable: number} | null>(null);
    const panel = React.useRef<HTMLDivElement>(null);
    const opener = React.useRef<HTMLButtonElement>(null);
    const was = React.useRef(false);
    React.useLayoutEffect(() => {
        if (shown) panel.current?.focus();
        else if (was.current) opener.current?.focus();
        was.current = Boolean(shown);
    }, [shown]);
    if (!shown) {
        return <><p>{readable ? t.undeclaredHelp : t.nothingToGuess}</p>
            <button type="button" ref={opener} disabled={!readable} onClick={() => setShown({schema: guess, unreadable})}>{t.declare}</button>
            <pre>{JSON.stringify(guess, null, 2)}</pre></>;
    }
    const {schema} = shown;
    const types = (part: Schema | undefined) => m.schemaTypes(part).map(type => t.types[type]).join(t.or);
    return <div className="make" role="group" aria-label={t.makeTitle} tabIndex={-1} ref={panel}
        onKeyDown={event => { if (event.key === 'Escape' && !maker.busy) { event.preventDefault(); setShown(null); } }}>
        <p><b>{t.makeTitle}</b></p>
        <dl><dt>{t.makeType}</dt><dd>{types(schema)}{schema.items && t.of(types(schema.items))}
            {schema.properties && <ul>{Object.entries(schema.properties).map(([key, part]) => <li key={key}><b>{key}</b>{t.colon}{types(part)}{part.items && t.of(types(part.items))}
                {!schema.required?.includes(key) && t.optional}</li>)}</ul>}
            {shown.unreadable > 0 && <p>{t.leftOut(shown.unreadable)}</p>}</dd>
            <dt>{t.makeBlock}</dt><dd><code>{t.block(name, JSON.stringify(schema))}</code></dd>
            <dt>{t.makePlace}</dt><dd>{maker.sprite === undefined ? t.onStage : t.onSprite(maker.sprite)}</dd></dl>
        {maker.addsExtension && <p>{t.addsExtension}</p>}
        <p>{t.notInScratch}</p>
        <div className="actions"><button type="button" className="main" disabled={maker.busy} onClick={() => maker.make(schema)}>{maker.busy ? t.making : t.make}</button>
            <button type="button" disabled={maker.busy} onClick={() => setShown(null)}>{t.cancel}</button></div>
    </div>;
}

/** How the list holds its items, and the way to change that. What changes is shown before it is done. */
function Holding({name, items, switcher}: {name: string; items: readonly ListItem[]; switcher: StorageSwitcher}) {
    const t = useText();
    const [isOpen, setIsOpen] = React.useState(false);
    const [to, setTo] = React.useState<Storage['id'] | null>(null);
    const panel = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => { if (to) panel.current?.focus(); }, [to]);
    const {said, busy} = switcher;
    const values = React.useMemo(() => items.some(m.isContainer), [items]);
    // Reading every item is only needed for what the open part shows.
    const plans = React.useMemo(() => isOpen ? {'json-text': m.switchTo(items, 'json-text'), native: m.switchTo(items, 'native')} : undefined, [items, isOpen]);
    const mixed = React.useMemo(() => !said && values && items.some(m.holdsJsonText), [said, values, items]);
    const now = said ?? (values ? 'native' : 'json-text');
    const plan = to && plans?.[to];
    const block = to && needsBlock(said, to);
    const example = plan && items.findIndex((item, index) => item !== plan.items[index]);
    const short = (item: ListItem) => { const text = typeof item === 'string' ? item : JSON.stringify(item); return text.length > 60 ? text.slice(0, 60) + '…' : text; };
    return <details className="schema" onToggle={event => { setIsOpen(event.currentTarget.open); if (!event.currentTarget.open) setTo(null); }}>
        <summary>{t.holding}{mixed ? t.bothWays : t.ways[now]}{!said && t.notSaid}</summary>
        {plans && (!to || !plan ? <><p>{t.aboutWays[now]}</p><div className="actions">
            {(['native', 'json-text'] as const).filter(way => needsBlock(said, way) || plans[way].changed).map(way =>
                <button type="button" key={way} onClick={() => setTo(way)}>{way === said ? t.joinTexts : t.switchTo[way]}</button>)}</div></> :
            <div className="make" role="group" aria-label={t.switchTitle[to]} tabIndex={-1} ref={panel}
                onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); setTo(null); } }}>
                <p><b>{t.switchTitle[to]}</b></p>
                <dl><dt>{t.changing}</dt><dd>{t.howMany(plan.changed, items.length)}
                    {plan.changed > 0 && <div>{t.nth(example! + 1)}{t.colon}{to === 'native' ? t.asText : t.asItself} → {to === 'native' ? t.asItself : t.asText} <code>{short(items[example!])}</code></div>}
                    {plan.unread > 0 && <div>{t.staysUnread(plan.unread)}</div>}
                    {said === 'native' && plan.alike > 0 && <div>{t.readsAlike(plan.alike)}</div>}</dd>
                    <dt>{t.theBlock}</dt><dd>{block ? <><code>{t.holdBlock(name, t.wayInBlock[to])}</code>{switcher.hasBlock && <div>{t.changesBlock}</div>}</> : t.noBlock}</dd>
                    {block && !switcher.hasBlock && <><dt>{t.makePlace}</dt><dd>{switcher.sprite === undefined ? t.onStage : t.onSprite(switcher.sprite)}</dd></>}</dl>
                {to === 'native' && <p>{t.blocksAdd}</p>}
                {block && !switcher.hasBlock && <>{switcher.addsExtension && <p>{t.addsExtension}</p>}<p>{t.notInScratch}</p></>}
                <div className="actions"><button type="button" className="main" disabled={busy} onClick={() => switcher.switchTo(to, () => setTo(null))}>{busy ? t.switching : t.doSwitch}</button>
                    <button type="button" disabled={busy} onClick={() => setTo(null)}>{t.cancel}</button></div>
            </div>)}
    </details>;
}

export function ListEditor(props: ListEditorProps) {
    const {items, storage, onSplice} = props;
    const t = labels(props.japanese ?? true);
    // A running project changes a few items at a time, so the others are not read again.
    const last = React.useRef<{items: readonly ListItem[]; rows: Row[]; storage: Storage} | undefined>(undefined);
    const rows = React.useMemo<Row[]>(() => {
        const old = last.current?.storage === storage ? last.current : undefined;
        return items.map((raw, index) => old && index < old.items.length && old.items[index] === raw ? old.rows[index] : {index, item: storage.decode(raw)});
    }, [items, storage]);
    last.current = {items, rows, storage};
    const decoded = React.useMemo(() => rows.map(row => row.item), [rows]);
    const kind = React.useMemo(() => decoded.length ? m.inferKind(decoded) : m.schemaKind(props.schema), [decoded, props.schema]);
    const keys = React.useMemo(() => m.columnKeys(decoded, kind, props.schema), [decoded, kind, props.schema]);
    const readable = React.useMemo(() => decoded.flatMap(item => item.ok ? [item.value] : []), [decoded]);
    const inferred = React.useMemo(() => m.inferSchema(readable), [readable]);
    const schema = props.schema ?? inferred;
    const [view, setView] = React.useState<'table' | 'tree'>(kind === 'nested' ? 'tree' : 'table');
    const [selected, setSelected] = React.useState(0);
    const [open, setOpen] = React.useState<ReadonlySet<string>>(() => new Set(kind === 'nested' ? [nodeId(0, []), nodeId(0, [0])] : []));
    const [column, setColumn] = React.useState<{name: string; error?: string} | null>(null);
    const editing = useEditing(props, t);
    const at = Math.min(selected, items.length - 1);
    const openTree = (index: number, path: Path) => {
        setOpen(new Set([...open, ...Array.from({length: path.length + 1}, (_, length) => nodeId(index, path.slice(0, length)))]));
        setSelected(index);
        setView('tree');
    };
    const change = (view: 'table' | 'tree') => { if (editing.commit()) setView(view); };
    const addRow = () => {
        if (!editing.commit()) return;
        const index = items.length ? at + 1 : 0;
        const value = m.emptyValue(schema, kind === 'matrix' || kind === 'nested' ? keys.length : 0);
        if (onSplice({index, removed: [], inserted: [storage.encode(value)]})) setSelected(index);
    };
    const move = (step: number) => {
        const first = step < 0 ? at - 1 : at;
        if (first < 0 || first + 1 >= items.length || !editing.commit()) return;
        if (onSplice({index: first, removed: [items[first], items[first + 1]], inserted: [items[first + 1], items[first]]})) setSelected(at + step);
    };
    const addColumn = (name?: string) => {
        const key = name ?? keys.length;
        const inserted = rows.map(({item}, index) => item.ok && m.isContainer(item.value) && Array.isArray(item.value) === (typeof key === 'number') ?
            storage.encode(m.setAt(item.value, [key], m.emptyValue(m.schemaAt(schema, [key]))), items[index]) : items[index]);
        onSplice({index: 0, removed: [...items], inserted});
        setColumn(null);
    };
    const raw = items[at];
    return <Text.Provider value={t}><section className="tw-variable-table">
        <div className="bar">
            <div className="switch" role="group" aria-label={t.view}>
                <button type="button" aria-pressed={view === 'table'} onClick={() => change('table')}>{t.table}</button>
                <button type="button" aria-pressed={view === 'tree'} onClick={() => change('tree')}>{t.tree}</button>
            </div>
            <span className="kind">{t.kinds[kind]} · {t.count(items.length)}</span>
            <button type="button" disabled={!props.onUndo} onClick={props.onUndo}>{t.undo}</button>
            <button type="button" disabled={!props.onRedo} onClick={props.onRedo}>{t.redo}</button>
        </div>
        <Conflict editing={editing} />
        {view === 'table' ? <Table {...{props, rows, kind, keys, schema, editing, openTree}} selected={at} select={setSelected} /> :
            <Tree {...{props, rows, schema, editing, open, setOpen}} selected={at} select={setSelected} />}
        <div className="bar foot">
            <button type="button" onClick={addRow}>{t.addRow}</button>
            {kind !== 'scalars' && kind !== 'nested' && (column ? <form className="addkey" onSubmit={event => {
                event.preventDefault();
                if (!column.name) return setColumn({...column, error: t.nameNeeded});
                if (keys.includes(column.name)) return setColumn({...column, error: t.nameTaken});
                addColumn(column.name);
            }}><input autoFocus aria-label={t.columnName} placeholder={t.columnName} value={column.name} onChange={event => setColumn({name: event.target.value})}
                    onKeyDown={event => { if (event.key === 'Escape') setColumn(null); }} /><button>{t.add}</button>{column.error && <span className="error" role="alert">{column.error}</span>}</form> :
                <button type="button" onClick={() => { if (editing.commit()) kind === 'matrix' ? addColumn() : setColumn({name: ''}); }}>{t.addColumn}</button>)}
            {at >= 0 && <span className="picked"><b>{t.nth(at + 1)}</b>
                <button type="button" aria-label={t.up(at + 1)} disabled={at === 0} onClick={() => move(-1)}>↑</button>
                <button type="button" aria-label={t.down(at + 1)} disabled={at === items.length - 1} onClick={() => move(1)}>↓</button>
                <button type="button" aria-label={t.removeItem(at + 1)} onClick={() => { if (editing.commit()) onSplice({index: at, removed: [raw], inserted: []}); }}>{t.remove}</button></span>}
        </div>
        {at >= 0 && <div className="raw"><b>{t.raw}{m.isContainer(raw) && t.asValue}</b><code>{typeof raw === 'string' ? raw || t.emptyRaw : JSON.stringify(raw)}</code></div>}
        {props.switcher && <Holding name={props.name} items={items} switcher={props.switcher} />}
        <details className="schema"><summary>{t.schema}{props.declaration ? /^\s*\{/.test(props.declaration.text) ? t.declared : props.declaration.text :
            props.schema ? t.declared : t.undeclared}{props.declaration?.problem && <span className="error" role="status">{t.unread(props.declaration.problem)}</span>}</summary>
            {props.maker && !props.schema && !props.declaration ?
                <Declare name={props.name} maker={props.maker} guess={inferred} readable={readable.length} unreadable={decoded.length - readable.length} /> :
                <>{props.schema && <p>{t.declaredHelp}</p>}<pre>{JSON.stringify(schema, null, 2)}</pre></>}</details>
    </section></Text.Provider>;
}
