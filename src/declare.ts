// SPDX-License-Identifier: MPL-2.0
/** Makes the block that declares what the items of a list hold, and takes it away again. */

/** The extension with the declaring block, and that block as projects save it. */
export const namedValues = 'kubohiroyanamedvalues';
const opcode = `${namedValues}_declareList`;

interface Input {name: string; block: string | null; shadow: string | null}
interface Field {name: string; value: unknown; id?: string | null; variableType?: string}
export interface Block {
    id: string; opcode: string; topLevel: boolean; shadow: boolean; parent: string | null; next: string | null;
    inputs: Record<string, Input | undefined>; fields: Record<string, Field | undefined>; x?: number | string; y?: number | string;
}
export interface DeclaringTarget {
    id: string;
    isStage?: boolean;
    sprite?: {name: string};
    blocks?: {_blocks: Record<string, Block | undefined>; deleteBlock(id: string): void};
    comments?: Record<string, {blockId?: string | null; x: number; y: number}>;
}
export interface DeclaringVM {
    runtime: {getTargetById(id: string): DeclaringTarget | undefined};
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
    /** The schema as JSON text. */
    text: string;
    /** Where the extension is found. Read only while it is not loaded. */
    catalog?: ExtensionCatalog;
    /** Whether the new declaration is read. The extension cannot see the project when it runs in a sandbox. */
    isRead(): boolean;
}
export type Failure = {failed: 'gone' | 'exists' | 'extension' | 'unread'; reason?: string};

const connected = (blocks: Record<string, Block | undefined>, block: Block, input: string) => blocks[block.inputs[input]?.block ?? ''];
/** The blocks that declare this list in one sprite or the stage. */
function declarations(target: DeclaringTarget | undefined, listId: string): Block[] {
    const blocks = target?.blocks?._blocks ?? {};
    return Object.values(blocks).filter((block): block is Block =>
        block?.opcode === opcode && connected(blocks, block, 'LIST')?.fields.LIST?.id === listId);
}
const schemaText = (target: DeclaringTarget, block: Block) => connected(target.blocks!._blocks, block, 'SCHEMA')?.fields.TEXT?.value;

/** Above every script and comment, where nothing is covered: scripts grow downwards. */
export function placeFor({blocks, comments = {}}: DeclaringTarget): {x: number; y: number} {
    const taken = [...Object.values(blocks?._blocks ?? {}).filter(block => block?.topLevel), ...Object.values(comments).filter(comment => !comment.blockId)]
        .map(item => ({x: Number(item!.x), y: Number(item!.y)})).filter(({x, y}) => Number.isFinite(x) && Number.isFinite(y));
    if (!taken.length) return {x: 40, y: 40};
    return {x: Math.min(...taken.map(({x}) => x)), y: Math.min(...taken.map(({y}) => y)) - 120};
}

function blocksFor(target: DeclaringTarget, {list, text}: Declaring): Block[] {
    const typed = (id: string, value: string): Block => ({id, opcode: 'text', topLevel: false, shadow: true, parent: 'declare', next: null,
        inputs: {}, fields: {TEXT: {name: 'TEXT', value}}});
    return [
        {id: 'declare', opcode, topLevel: true, shadow: false, parent: null, next: null, fields: {}, ...placeFor(target),
            inputs: {LIST: {name: 'LIST', block: 'list', shadow: 'under'}, SCHEMA: {name: 'SCHEMA', block: 'schema', shadow: 'schema'}}},
        {id: 'list', opcode: 'data_listcontents', topLevel: false, shadow: false, parent: 'declare', next: null, inputs: {},
            fields: {LIST: {name: 'LIST', id: list.id, value: list.name, variableType: 'list'}}},
        typed('under', ''), typed('schema', text)
    ];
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
    const {vm, targetId, list, text} = request;
    const target = vm.runtime.getTargetById(targetId);
    if (!target?.blocks || !vm.shareBlocksToTarget) return {failed: 'gone'};
    if (declarations(target, list.id).length) return {failed: 'exists'};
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
    if (!read) for (const block of declarations(target, list.id)) if (schemaText(target, block) === text) target.blocks.deleteBlock(block.id);
    show(vm, targetId);
    return read ? undefined : {failed: 'unread'};
}

/**
 * Take the block away. Only as it was made: a block that now says something else, or has others attached, stays.
 * One that is already gone needs nothing.
 */
export function removeDeclaration({vm, targetId, list, text}: Pick<Declaring, 'vm' | 'targetId' | 'list' | 'text'>): boolean {
    const target = vm.runtime.getTargetById(targetId);
    const found = declarations(target, list.id);
    if (!target || !found.length) return true;
    const own = found.find(block => schemaText(target, block) === text && block.topLevel && !block.next);
    if (!own) return false;
    target.blocks!.deleteBlock(own.id);
    show(vm, targetId);
    return true;
}
