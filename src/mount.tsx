// SPDX-License-Identifier: MPL-2.0
/** Connects the editor to a list variable of a running project. */
import * as React from 'react';
import {commitVariableValue} from '@kubohiroya/turbowarp-plus-editor-project-model/sprite-variable-edit';
import {render, unmountComponentAtNode} from 'react-dom';
import {css} from './css.ts';
import {makeDeclaration, namedValues, removeDeclaration, sayStorage, saysStorage, unsayStorage, type Said, type DeclaringTarget, type DeclaringVM, type ExtensionCatalog} from './declare.ts';
import {labels} from './labels.ts';
import {ListEditor, needsBlock} from './list-editor.tsx';
import {readSchema} from './read-schema.ts';
import {applySplice, guessStorage, invert, jsonText, native, spliceBetween, switchTo, type ListItem, type Schema, type Splice, type Storage} from './model.ts';

interface Variable {id: string; name: string; type: string; value: unknown; _monitorUpToDate?: boolean}
export interface VariableTableVM extends Omit<DeclaringVM, 'runtime'> {
    runtime: {
        getTargetById(id: string): DeclaringTarget & {variables: Record<string, Variable>} | undefined;
        emitProjectChanged?(): void;
    };
    setVariableValue(targetId: string, variableId: string, value: unknown): boolean;
}
export interface VariableTableOptions {
    vm: VariableTableVM;
    targetId: string;
    variableId: string;
    getLocale(): string;
    /** How the list holds objects and arrays. Otherwise the project says so, or the items do. */
    storage?: Storage;
    /**
     * Where Named Values is found when the user declares a type and the project does not have it yet. Without this, the
     * project must already have it.
     */
    catalog?: ExtensionCatalog;
    /** Called once when the variable or its sprite no longer exists. */
    onGone?(): void;
}

/** What the project declares for the items of a list. Without a schema or an error, nothing there can read schemas. */
export interface ListDeclaration {
    readonly text: string;
    readonly schema?: Readonly<Record<string, unknown>>;
    readonly error?: string;
}
/** An extension that declares lists, such as Named Values. It is found on the runtime by this method. */
interface DeclaringExtension {getListDeclaration(targetId: string, listId: string): ListDeclaration | undefined}

/**
 * The editor drops an extension that no block uses, so Named Functions is often absent where the schema is JSON. That
 * is read here instead. Kept for each answer, since the same one comes back on every look.
 */
const readHere = new WeakMap<ListDeclaration, ListDeclaration>();
function withSchema(found: ListDeclaration): ListDeclaration {
    if (found.schema || found.error !== undefined) return found;
    const known = readHere.get(found);
    if (known) return known;
    const read = {...found, ...readSchema(found.text) as Pick<ListDeclaration, 'schema' | 'error'> | undefined};
    readHere.set(found, read);
    return read;
}

function readDeclaration({vm, targetId, variableId}: VariableTableOptions): ListDeclaration | undefined {
    for (const [key, extension] of Object.entries(vm.runtime) as [string, Partial<DeclaringExtension> | null | undefined][]) {
        if (!key.startsWith('ext_') || typeof extension?.getListDeclaration !== 'function') continue;
        try {
            const found = extension.getListDeclaration(targetId, variableId);
            if (found) return withSchema(found);
        } catch { /* An extension that fails leaves the list as it is without a declaration. */ }
    }
}

/** An extension whose blocks say how a list holds its items. It is found on the runtime by this method. */
interface HoldingExtension {getListStorage(targetId: string, listId: string): Storage['id'] | undefined}
function readStorage({vm, targetId, variableId}: VariableTableOptions): Storage | undefined {
    for (const [key, extension] of Object.entries(vm.runtime) as [string, Partial<HoldingExtension> | null | undefined][]) {
        if (!key.startsWith('ext_') || typeof extension?.getListStorage !== 'function') continue;
        try {
            const found = [jsonText, native].find(({id}) => id === extension.getListStorage!(targetId, variableId));
            if (found) return found;
        } catch { /* An extension that fails leaves the list as it is without the block. */ }
    }
}

/** The most items a Scratch list takes. */
export const maxItems = 200_000;
const maxHistory = 100;
/** Another way to hold the list: what was said, unless the project already meant it, and the items that changed. */
interface Switched {to: Storage['id']; said?: Said; items?: Splice}
/** One step of the history: a change of the items, a declaration that was made, as JSON text, or a switch. */
type Step = Splice | {declared: string} | {switched: Switched};

function Connected({options, refreshed}: {options: VariableTableOptions; refreshed(listener: () => void): void}) {
    const {vm, targetId, variableId} = options;
    const read = () => {
        const variable = vm.runtime.getTargetById(targetId)?.variables[variableId];
        return variable?.type === 'list' && Array.isArray(variable.value) ? variable : undefined;
    };
    const [variable, setVariable] = React.useState(() => ({name: read()?.name ?? '', items: [...read()?.value as ListItem[] ?? []], japanese: /^ja(?:-|$)/i.test(options.getLocale()), declaration: readDeclaration(options), storage: options.storage ?? readStorage(options)}));
    const [history, setHistory] = React.useState<{done: Step[]; undone: Step[]}>({done: [], undone: []});
    const [notice, setNotice] = React.useState('');
    const [making, setMaking] = React.useState(false);
    const shown = React.useRef(variable);
    const refresh = () => {
        const current = read();
        if (!current) return;
        const next = current.value as ListItem[];
        const {items, name, japanese, declaration, storage} = shown.current;
        const ja = /^ja(?:-|$)/i.test(options.getLocale());
        // Blocks change the list in place, so its items are compared and a copy is kept.
        const same = next.length === items.length && next.every((item, index) => item === items[index]);
        // The declaration is read again after every change of the project, mostly to the same.
        const latest = readDeclaration(options);
        const declared = latest === declaration || JSON.stringify(latest) === JSON.stringify(declaration) ? declaration : latest;
        const holding = options.storage ?? readStorage(options);
        if (same && name === current.name && japanese === ja && declared === declaration && holding === storage) return;
        setVariable(shown.current = {name: current.name, items: same ? items : [...next], japanese: ja, declaration: declared, storage: holding});
    };
    refreshed(refresh);
    const closed = React.useRef(false);
    React.useLayoutEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
    const t = labels(variable.japanese);
    const {declaration} = variable;
    const storage = React.useMemo(() => variable.storage ?? guessStorage(variable.items), [variable.storage, variable.items]);
    const shownDeclaration = React.useMemo(() => declaration && {text: declaration.text,
        problem: declaration.schema ? undefined : declaration.error ?? t.needsNamedFunctions}, [declaration, t]);
    const splice = (change: Splice, failure: string, same = storage.same) => {
        const current = read();
        if (!current) return false;
        const items = applySplice(current.value as ListItem[], change, same);
        const full = items && items.length > maxItems && change.inserted.length > change.removed.length;
        if (!items || full) {
            setNotice(full ? t.full : failure);
            return false;
        }
        if (closed.current || !commitVariableValue(vm, targetId, variableId, items, current)) return false;
        setNotice('');
        refresh();
        return true;
    };
    const record = (change: Step) => setHistory(({done}) => ({done: [...done, change].slice(-maxHistory), undone: []}));
    const declare = async (text: string, after: () => void) => {
        const list = read();
        if (!list || making) return;
        setMaking(true);
        const failure = await makeDeclaration({vm, targetId, list, kind: 'type', text, catalog: options.catalog,
            isRead: () => !closed.current && read() === list && readDeclaration(options)?.text === text});
        // The tab may have closed while the extension loaded.
        if (closed.current) return;
        setMaking(false);
        setNotice(failure ? t.notDeclared[failure.failed] + (failure.reason ? `（${failure.reason}）` : '') : '');
        refresh();
        if (!failure) after();
    };
    const switchStorage = async (to: Storage['id'], after: (done: Switched) => void) => {
        const list = read();
        if (!list || making) return;
        let said: Said | undefined;
        if (needsBlock(readStorage(options)?.id, to)) {
            setMaking(true);
            const result = await sayStorage({vm, targetId, list, text: to, catalog: options.catalog,
                isRead: () => !closed.current && read() === list && readStorage(options)?.id === to});
            if (closed.current) return;
            setMaking(false);
            if ('failed' in result) {
                refresh();
                return setNotice(t.notSwitched[result.failed] + (result.reason ? `（${result.reason}）` : ''));
            }
            said = result;
        }
        // A new variable can reuse the ID while the storage extension is loading.
        if (read() !== list) return refresh();
        const before = [...list.value as ListItem[]];
        const items = spliceBetween(before, switchTo(before, to).items);
        if (items && !splice(items, t.notApplied, native.same)) {
            if (said) unsayStorage({vm, targetId, list, text: to}, said);
            return refresh();
        }
        setNotice('');
        refresh();
        after({to, said, items});
    };
    const switchBack = ({to, said, items}: Switched) => {
        // The items first: they only go back while they are as they were left.
        if (items && !splice(invert(items), t.notUndone, native.same)) return false;
        if (said && !unsayStorage({vm, targetId, list: {id: variableId, name: variable.name}, text: to}, said)) {
            if (items) splice(items, t.notUndone, native.same);
            setNotice(t.storageChanged);
            return false;
        }
        setNotice('');
        refresh();
        return true;
    };
    const step = (from: 'done' | 'undone') => () => {
        const change = history[from][history[from].length - 1];
        const finish = () => setHistory(({done, undone}) => from === 'done' ? {done: done.slice(0, -1), undone: [...undone, change]} :
            {done: [...done, change], undone: undone.slice(0, -1)});
        if ('switched' in change) {
            const {switched} = change;
            if (from === 'done') return void (switchBack(switched) && finish());
            return void switchStorage(switched.to, done => setHistory(({done: steps, undone}) => ({done: [...steps, {switched: done}], undone: undone.slice(0, -1)})));
        }
        if ('declared' in change) {
            if (from === 'undone') return void declare(change.declared, finish);
            if (!removeDeclaration({vm, targetId, list: {id: variableId, name: variable.name}, kind: 'type', text: change.declared})) return setNotice(t.declarationChanged);
            setNotice('');
            refresh();
            return finish();
        }
        if (splice(from === 'done' ? invert(change) : change, t.notUndone)) finish();
    };
    const target = vm.runtime.getTargetById(targetId);
    const place = vm.shareBlocksToTarget && target?.blocks && {busy: making, sprite: target.isStage ? undefined : target.sprite?.name ?? '',
        addsExtension: !vm.extensionManager?.isExtensionLoaded(namedValues)};
    const switcher = !place || options.storage ? undefined : {...place, said: variable.storage?.id,
        hasBlock: saysStorage({vm, targetId, list: {id: variableId, name: variable.name}}),
        switchTo: (to: Storage['id'], done: () => void) => void switchStorage(to, switched => { record({switched}); done(); })};
    const maker = declaration || !place ? undefined : {...place,
        make: (schema: Schema) => { const text = JSON.stringify(schema); void declare(text, () => record({declared: text})); }
    };
    return <>
        {notice && <div className="tw-variable-table tw-variable-table--notice"><p className="notice" role="status">{notice}</p></div>}
        <ListEditor name={variable.name} items={variable.items} storage={storage} japanese={variable.japanese}
            schema={declaration?.schema as Schema | undefined} declaration={shownDeclaration} maker={maker} switcher={switcher}
            onSplice={change => {
                const ok = splice(change, t.notApplied);
                if (ok) record(change);
                return ok;
            }}
            onUndo={history.done.length && !making ? step('done') : undefined} onRedo={history.undone.length && !making ? step('undone') : undefined} />
    </>;
}

/** Show the list in `element`, following its values as the project runs. */
export function mountVariableTable(element: HTMLElement, options: VariableTableOptions): {dispose(): void} {
    const style = element.ownerDocument.createElement('style');
    style.textContent = css;
    const root = element.ownerDocument.createElement('div');
    root.style.cssText = 'display:flex;flex-direction:column;height:100%;min-height:0';
    element.append(style, root);
    let refresh = () => {};
    render(<Connected options={options} refreshed={listener => { refresh = listener; }} />, root);
    // Values change without an event. A long list that takes long to draw is looked at less often.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
        const variable = options.vm.runtime.getTargetById(options.targetId)?.variables[options.variableId];
        if (variable?.type !== 'list') {
            timer = undefined;
            options.onGone?.();
            return;
        }
        const start = performance.now();
        if (root.checkVisibility?.() !== false) refresh();
        timer = setTimeout(watch, Math.max(100, (performance.now() - start) * 5));
    };
    timer = setTimeout(watch, 100);
    return {
        dispose() {
            clearTimeout(timer);
            unmountComponentAtNode(root);
            root.remove();
            style.remove();
        }
    };
}
