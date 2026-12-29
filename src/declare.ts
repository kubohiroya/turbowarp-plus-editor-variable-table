// SPDX-License-Identifier: MPL-2.0
/** Makes the blocks that say what the items of a list are and how the list holds them, and takes them away again. */

/** The extension with these blocks. */
export const namedValues = 'kubohiroyanamedvalues';
/** A block names the list and says one thing about it: the schema of an item as JSON text, or how items are held. */
export type Kind = 'type' | 'storage';
const opcodes: Record<Kind, string> = {type: `${namedValues}_declareList`, storage: `${namedValues}_holdList`};

interface Input {name: string; block: string | null; shadow: string | null}
interface Field {name: string; value: unknown; id?: string | null; variableType?: string}
export interface Block {
    id: string; opcode: string; topLevel: boolean; shadow: boolean; parent: string | null; next: string | null;
    inputs: Record<string, Input | undefined>; fields: Record<string, Field | undefined>; x?: number | string; y?: number | string;
}
/** An edit of the code, as Blockly tells it. */
type BlockEdit = {type: 'change'; blockId: string; element: 'field'; name: string; oldValue: string; newValue: string; toJson(): object} |
    {type: 'delete'; blockId: string; ids: string[]; oldXml?: Element; toJson(): object};
export interface DeclaringTarget {
    id: string;
    isStage?: boolean;
    sprite?: {name: string};
    blocks?: {_blocks: Record<string, Block | undefined>; deleteBlock(id: string): void;
        /** Where the edits of the code arrive. The editor sends what comes through here to other tabs with the project. */
        blocklyListen?(event: BlockEdit): void; blockToXML?(id: string, comments: unknown): string};
    comments?: Record<string, {blockId?: string | null; x: number; y: number}>;
}
export interface DeclaringVM {
    runtime: {getTargetById(id: string): DeclaringTarget | undefined; emitProjectChanged?(): void};
    extensionManager?: {isExtensionLoaded(id: string): boolean};
    editingTarget?: {id: string} | null;
    /** Loads the extensions that the blocks need, then adds the blocks under new ids. */
    shareBlocksToTarget?(blocks: {blocks: Block[]; extensionURLs: Record<string, string>}, targetId: string): Promise<unknown>;
    refreshWorkspace?(): void;
}
/** The list of extensions that the editor offers. */
export interface ExtensionCatalog {read(signal: AbortSignal): Promise<{catalog: unknown}>}
export interface Declaring {
    vm: DeclaringVM;
    targetId: string;
    list: {id: string; name: string};
    kind: Kind;
    /** What the block says. */
    text: string;
    /** Where the extension is found. Read only while it is not loaded. */
    catalog?: ExtensionCatalog;
    /** Whether the new declaration is read. The extension cannot see the project when it runs in a sandbox. */
    isRead(): boolean;
}
export type Failure = {failed: 'gone' | 'exists' | 'extension' | 'unread'; reason?: string};

const connected = (blocks: Record<string, Block | undefined>, block: Block, input: string) => blocks[block.inputs[input]?.block ?? ''];
/** The blocks that declare this list in one sprite or the stage. */
function declarations(target: DeclaringTarget | undefined, listId: string, kind: Kind): Block[] {
    const blocks = target?.blocks?._blocks ?? {};
    return Object.values(blocks).filter((block): block is Block =>
        block?.opcode === opcodes[kind] && connected(blocks, block, 'LIST')?.fields.LIST?.id === listId);
}
const said = (target: DeclaringTarget, block: Block, kind: Kind) =>
    kind === 'storage' ? block.fields.STORAGE?.value : connected(target.blocks!._blocks, block, 'SCHEMA')?.fields.TEXT?.value;

/** Above every script and comment, where nothing is covered: scripts grow downwards. */
export function placeFor({blocks, comments = {}}: DeclaringTarget): {x: number; y: number} {
    const taken = [...Object.values(blocks?._blocks ?? {}).filter(block => block?.topLevel), ...Object.values(comments).filter(comment => !comment.blockId)]
        .map(item => ({x: Number(item!.x), y: Number(item!.y)})).filter(({x, y}) => Number.isFinite(x) && Number.isFinite(y));
    if (!taken.length) return {x: 40, y: 40};
    return {x: Math.min(...taken.map(({x}) => x)), y: Math.min(...taken.map(({y}) => y)) - 120};
}

function blocksFor(target: DeclaringTarget, {list, kind, text}: Declaring): Block[] {
    const typed = (id: string, value: string): Block => ({id, opcode: 'text', topLevel: false, shadow: true, parent: 'declare', next: null,
        inputs: {}, fields: {TEXT: {name: 'TEXT', value}}});
    return [
        {id: 'declare', opcode: opcodes[kind], topLevel: true, shadow: false, parent: null, next: null, ...placeFor(target),
            fields: kind === 'storage' ? {STORAGE: {name: 'STORAGE', value: text}} : {},
            inputs: {LIST: {name: 'LIST', block: 'list', shadow: 'under'}, ...kind === 'type' && {SCHEMA: {name: 'SCHEMA', block: 'schema', shadow: 'schema'}}}},
        {id: 'list', opcode: 'data_listcontents', topLevel: false, shadow: false, parent: 'declare', next: null, inputs: {},
            fields: {LIST: {name: 'LIST', id: list.id, value: list.name, variableType: 'list'}}},
        typed('under', ''), ...kind === 'type' ? [typed('schema', text)] : []
    ];
}
/** Every block of a script that starts with `id`, and the shadows under them. */
function idsFrom(blocks: Record<string, Block | undefined>, id: string | null): string[] {
    const block = blocks[id ?? ''];
    return block ? [block.id, ...new Set(Object.values(block.inputs).flatMap(input => [...idsFrom(blocks, input!.block), ...idsFrom(blocks, input!.shadow)])),
        ...idsFrom(blocks, block.next)] : [];
}
function deleteBlock({blocks, comments}: DeclaringTarget, blockId: string) {
    if (!blocks!.blocklyListen) return blocks!.deleteBlock(blockId);
    const edit = {type: 'delete' as const, blockId, ids: idsFrom(blocks!._blocks, blockId)};
    const xml = typeof DOMParser === 'undefined' ? undefined : blocks!.blockToXML?.(blockId, comments);
    blocks!.blocklyListen({...edit, oldXml: xml ? new DOMParser().parseFromString(xml, 'text/xml').documentElement : undefined, toJson: () => edit});
}
const catalogTimeout = 15_000;
/** Where the catalog has an extension. Whether the project may load it from there is up to the VM. */
async function addressOf(catalog: ExtensionCatalog, id: string): Promise<string | undefined> {
    const {extensions} = (await catalog.read(AbortSignal.timeout(catalogTimeout))).catalog as {extensions?: {id?: unknown; url?: unknown}[]};
    const url = Array.isArray(extensions) ? extensions.find(entry => entry?.id === id)?.url : undefined;
    return typeof url === 'string' ? url : undefined;
}
const show = (vm: DeclaringVM, targetId: string) => { if (vm.editingTarget?.id === targetId) vm.refreshWorkspace?.(); };

/** Add the block to the sprite or stage that has the list. Nothing is left behind when it fails. */
export async function makeDeclaration(request: Declaring): Promise<Failure | undefined> {
    const {vm, targetId, list, kind, text} = request;
    const target = vm.runtime.getTargetById(targetId);
    if (!target?.blocks || !vm.shareBlocksToTarget) return {failed: 'gone'};
    if (declarations(target, list.id, kind).length) return {failed: 'exists'};
    const extensionURLs: Record<string, string> = {};
    try {
        if (!vm.extensionManager?.isExtensionLoaded(namedValues)) {
            const url = request.catalog && await addressOf(request.catalog, namedValues);
            if (!url) return {failed: 'extension'};
            extensionURLs[namedValues] = url;
        }
        await vm.shareBlocksToTarget({blocks: blocksFor(target, request), extensionURLs}, targetId);
    } catch (error) {
        return {failed: 'extension', reason: error instanceof Error ? error.message : String(error ?? '')};
    }
    if (vm.runtime.getTargetById(targetId) !== target) return {failed: 'gone'};
    const read = request.isRead();
    if (!read) for (const block of declarations(target, list.id, kind)) if (said(target, block, kind) === text) deleteBlock(target, block.id);
    show(vm, targetId);
    return read ? undefined : {failed: 'unread'};
}

/**
 * Take the block away. Only as it was made: a block that now says something else, or has others attached, stays.
 * One that is already gone needs nothing.
 */
export function removeDeclaration({vm, targetId, list, kind, text}: Pick<Declaring, 'vm' | 'targetId' | 'list' | 'kind' | 'text'>): boolean {
    const target = vm.runtime.getTargetById(targetId);
    const found = declarations(target, list.id, kind);
    if (!target || !found.length) return true;
    const own = found.find(block => said(target, block, kind) === text && block.topLevel && !block.next);
    if (!own) return false;
    deleteBlock(target, own.id);
    show(vm, targetId);
    return true;
}

type Place = Pick<Declaring, 'vm' | 'targetId' | 'list'>;
/** Whether the sprite or stage with the list has a block that says how the list is held. */
export const saysStorage = ({vm, targetId, list}: Place) => declarations(vm.runtime.getTargetById(targetId), list.id, 'storage').length > 0;

/** What was done to say how a list is held, to take back: a block was made, or the ones there said something else. */
export type Said = {made: true} | {made?: false; before: {id: string; value: string}[]};
function setStorage({vm, targetId}: Place, changes: {id: string; value: string}[]) {
    const {blocks} = vm.runtime.getTargetById(targetId)!;
    for (const {id, value} of changes) {
        const edit = {type: 'change' as const, blockId: id, element: 'field' as const, name: 'STORAGE',
            oldValue: String(blocks!._blocks[id]!.fields.STORAGE?.value ?? ''), newValue: value};
        blocks!.blocklyListen!({...edit, toJson: () => edit});
    }
    vm.runtime.emitProjectChanged?.();
    show(vm, targetId);
}
/** Say it with the blocks that are there, or with a new one. Nothing is left changed when it fails. */
export async function sayStorage(request: Omit<Declaring, 'kind'>): Promise<Failure | Said> {
    const target = request.vm.runtime.getTargetById(request.targetId);
    const found = declarations(target, request.list.id, 'storage');
    if (!found.length) return await makeDeclaration({...request, kind: 'storage'}) ?? {made: true};
    if (!target!.blocks!.blocklyListen) return {failed: 'gone'};
    const before = found.map(({id, fields}) => ({id, value: String(fields.STORAGE?.value ?? '')}));
    setStorage(request, before.map(({id}) => ({id, value: request.text})));
    if (request.isRead()) return {before};
    setStorage(request, before);
    return {failed: 'unread'};
}
/** Only while the blocks still say what was said here. */
export function unsayStorage(request: Place & {text: string}, done: Said): boolean {
    if (done.made) return removeDeclaration({...request, kind: 'storage'});
    const target = request.vm.runtime.getTargetById(request.targetId);
    const now = declarations(target, request.list.id, 'storage');
    if (done.before.some(({id}) => now.find(block => block.id === id)?.fields.STORAGE?.value !== request.text)) return false;
    setStorage(request, done.before);
    return true;
}
