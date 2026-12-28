// SPDX-License-Identifier: MPL-2.0
/** Connects the editor to a list variable of a running project. */
import * as React from 'react';
import {render, unmountComponentAtNode} from 'react-dom';
import {css} from './css.ts';
import {labels} from './labels.ts';
import {ListEditor} from './list-editor.tsx';
import {applySplice, invert, jsonText, type ListItem, type Splice, type Storage} from './model.ts';

interface Variable {id: string; name: string; type: string; value: unknown; _monitorUpToDate?: boolean}
export interface VariableTableVM {
    runtime: {
        getTargetById(id: string): {variables: Record<string, Variable>} | undefined;
        emitProjectChanged?(): void;
    };
    setVariableValue(targetId: string, variableId: string, value: unknown): boolean;
}
export interface VariableTableOptions {
    vm: VariableTableVM;
    targetId: string;
    variableId: string;
    getLocale(): string;
    /** How the list holds objects and arrays. JSON text unless told otherwise. */
    storage?: Storage;
    /** Called once when the variable or its sprite no longer exists. */
    onGone?(): void;
}

/** The most items a Scratch list takes. */
export const maxItems = 200_000;
const maxHistory = 100;

function Connected({options, refreshed}: {options: VariableTableOptions; refreshed(listener: () => void): void}) {
    const {vm, targetId, variableId, storage = jsonText} = options;
    const read = () => {
        const variable = vm.runtime.getTargetById(targetId)?.variables[variableId];
        return variable?.type === 'list' && Array.isArray(variable.value) ? variable : undefined;
    };
    const [variable, setVariable] = React.useState(() => ({name: read()?.name ?? '', items: [...read()?.value as ListItem[] ?? []], japanese: /^ja(?:-|$)/i.test(options.getLocale())}));
    const [history, setHistory] = React.useState<{done: Splice[]; undone: Splice[]}>({done: [], undone: []});
    const [notice, setNotice] = React.useState('');
    const shown = React.useRef(variable);
    const refresh = () => {
        const current = read();
        if (!current) return;
        const next = current.value as ListItem[];
        const {items, name, japanese} = shown.current;
        const ja = /^ja(?:-|$)/i.test(options.getLocale());
        // Blocks change the list in place, so its items are compared and a copy is kept.
        const same = next.length === items.length && next.every((item, index) => item === items[index]);
        if (same && name === current.name && japanese === ja) return;
        setVariable(shown.current = {name: current.name, items: same ? items : [...next], japanese: ja});
    };
    refreshed(refresh);
    const t = labels(variable.japanese);
    const splice = (change: Splice, failure: string) => {
        const current = read();
        if (!current) return false;
        const items = applySplice(current.value as ListItem[], change, storage.same);
        const full = items && items.length > maxItems && change.inserted.length > change.removed.length;
        if (!items || full) {
            setNotice(full ? t.full : failure);
            return false;
        }
        if (!vm.setVariableValue(targetId, variableId, items)) return false;
        current._monitorUpToDate = false;
        vm.runtime.emitProjectChanged?.();
        setNotice('');
        refresh();
        return true;
    };
    const step = (from: 'done' | 'undone') => () => {
        const change = history[from][history[from].length - 1];
        if (!splice(from === 'done' ? invert(change) : change, t.notUndone)) return;
        const rest = history[from].slice(0, -1);
        setHistory(from === 'done' ? {done: rest, undone: [...history.undone, change]} : {done: [...history.done, change], undone: rest});
    };
    return <>
        {notice && <div className="tw-variable-table tw-variable-table--notice"><p className="notice" role="status">{notice}</p></div>}
        <ListEditor name={variable.name} items={variable.items} storage={storage} japanese={variable.japanese}
            onSplice={change => {
                const ok = splice(change, t.notApplied);
                if (ok) setHistory(({done}) => ({done: [...done, change].slice(-maxHistory), undone: []}));
                return ok;
            }}
            onUndo={history.done.length ? step('done') : undefined} onRedo={history.undone.length ? step('undone') : undefined} />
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
