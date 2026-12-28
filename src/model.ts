// SPDX-License-Identifier: MPL-2.0
/**
 * Structured values in a Scratch list. How one item is held is the business of a `Storage` alone; the table, the tree
 * and the edits only see decoded values. No DOM and no VM here.
 */
export type Json = null | boolean | number | string | Json[] | {[key: string]: Json};
/** One item as the VM holds it. */
export type ListItem = Json;
export type Path = readonly (string | number)[];
export type Decoded = {ok: true; value: Json} | {ok: false; text: string; reason: 'syntax' | 'precision'};
export type Kind = 'objects' | 'matrix' | 'nested' | 'scalars' | 'mixed';
export type JsonType = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';

export const typeOf = (value: Json): JsonType =>
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value as JsonType;
export const isContainer = (value: Json | undefined): value is Json[] | {[key: string]: Json} =>
    typeof value === 'object' && value !== null;

/** A number that JSON.parse would silently round, such as a 20-digit id. */
const losesDigits = (text: string) => (text.replace(/"(?:[^"\\]|\\.)*"/g, '""').match(/-?\d[\d.eE+-]*/g) ?? [])
    .some(token => /^-?\d+$/.test(token) && !Number.isSafeInteger(Number(token)));

/** How a list holds structured items. Saved in the declaration of the variable, so a project can move from one to another. */
export interface Storage {
    readonly id: 'json-text' | 'native';
    decode(item: ListItem): Decoded;
    encode(value: Json): ListItem;
    /** Whether an item is still the one that was read. */
    same(a: ListItem | undefined, b: ListItem | undefined): boolean;
}

/**
 * Plan A: every item stays a string, number or boolean, so the project opens in Scratch. Only text that starts as an
 * object or an array is read as JSON: `3`, `true` and `null` stay as Scratch has them.
 */
export const jsonText: Storage = {
    id: 'json-text',
    decode(item) {
        if (typeof item !== 'string' || !/^\s*[[{]/.test(item)) return {ok: true, value: item};
        try {
            const value = JSON.parse(item) as Json;
            return losesDigits(item) ? {ok: false, text: item, reason: 'precision'} : {ok: true, value};
        } catch {
            return {ok: false, text: item, reason: 'syntax'};
        }
    },
    encode: value => value === null || typeof value === 'object' ? JSON.stringify(value) : value,
    same: (a, b) => a === b
};

/**
 * Plan B: the item is the object or array itself. Edits never write into it, since a clone shares it with its
 * original. Blocks must replace items in the same way: a change made in place could not be told from no change.
 */
export const native: Storage = {
    id: 'native',
    decode: value => ({ok: true, value}),
    encode: value => value,
    same: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)
};

/** The same list held another way. An item that cannot be read stays as it is. */
export const convert = (items: readonly ListItem[], from: Storage, to: Storage) => items.map(item => {
    const decoded = from.decode(item);
    return decoded.ok ? to.encode(decoded.value) : item;
});

/** How deep arrays go. A row of plain values is 1. */
const depth = (value: Json): number => Array.isArray(value) ? 1 + Math.max(0, ...value.map(depth)) : 0;

export function inferKind(items: readonly Decoded[]): Kind {
    const kinds = new Set(items.map(item => !item.ok ? 'text' : !isContainer(item.value) ? 'scalar' :
        !Array.isArray(item.value) ? 'object' : depth(item.value) > 1 ? 'deep' : 'row'));
    if (!kinds.size || (kinds.size === 1 && kinds.has('scalar'))) return 'scalars';
    if (kinds.size === 1 && kinds.has('object')) return 'objects';
    if (kinds.has('deep') && [...kinds].every(kind => kind === 'deep' || kind === 'row')) return 'nested';
    if (kinds.size === 1 && kinds.has('row')) return 'matrix';
    return 'mixed';
}

/** The columns of the table: every property in order of first appearance, or the positions of the longest row. */
export function columnKeys(items: readonly Decoded[], kind: Kind): (string | number)[] {
    if (kind === 'scalars') return [];
    if (kind === 'matrix' || kind === 'nested') {
        const width = items.reduce((max, item) => item.ok && Array.isArray(item.value) ? Math.max(max, item.value.length) : max, 0);
        return Array.from({length: width}, (_, index) => index);
    }
    const keys = new Set<string>();
    for (const item of items) if (item.ok && isContainer(item.value) && !Array.isArray(item.value))
        for (const key of Object.keys(item.value)) keys.add(key);
    return [...keys];
}

export function getAt(value: Json, path: Path): Json | undefined {
    let current: Json | undefined = value;
    for (const key of path) {
        if (!isContainer(current) || !Object.hasOwn(current, key) || (Array.isArray(current) && typeof key !== 'number')) return undefined;
        current = (current as Record<string | number, Json>)[key];
    }
    return current;
}
/** A copy with the value at `path` replaced, or removed when `next` is undefined. The original never changes. */
export function setAt(value: Json, path: Path, next: Json | undefined): Json {
    if (!path.length) return next === undefined ? value : next;
    const [key, ...rest] = path;
    if (Array.isArray(value)) {
        const copy = [...value];
        const index = key as number;
        if (!rest.length && next === undefined) copy.splice(index, 1);
        else {
            while (copy.length < index) copy.push(null);
            copy[index] = rest.length ? setAt(copy[index], rest, next) : next!;
        }
        return copy;
    }
    if (!isContainer(value)) return value;
    // Built from entries, so a key such as `__proto__` stays an ordinary property.
    const entries = Object.entries(value);
    const at = entries.findIndex(([name]) => name === key);
    if (!rest.length && next === undefined) return Object.fromEntries(entries.filter((_, index) => index !== at));
    const entry: [string, Json] = [String(key), rest.length ? setAt(entries[at][1], rest, next) : next!];
    if (at < 0) entries.push(entry); else entries[at] = entry;
    return Object.fromEntries(entries);
}

/** What was typed, read as the type of the cell. Undefined when the text is not of that type. */
export function parseInput(text: string, type: JsonType): Json | undefined {
    switch (type) {
    case 'string': return text;
    case 'number': {
        const number = Number(text.normalize('NFKC'));
        return text.trim() && Number.isFinite(number) ? number : undefined;
    }
    case 'boolean': return text === 'true' ? true : text === 'false' ? false : undefined;
    case 'null': return null;
    case 'array': return [];
    case 'object': return {};
    }
}

export type Schema = {type: JsonType | JsonType[]; items?: Schema; properties?: Record<string, Schema>; required?: string[]};
const order: JsonType[] = ['string', 'number', 'boolean', 'object', 'array', 'null'];
/** The JSON Schema that every value fits, in the subset that structured-data checks. */
export function inferSchema(values: readonly Json[]): Schema {
    const types = order.filter(type => values.some(value => typeOf(value) === type));
    const schema: Schema = {type: types.length === 1 ? types[0] : types.length ? types : 'string'};
    const arrays = values.filter(Array.isArray).flat() as Json[];
    if (arrays.length) schema.items = inferSchema(arrays);
    const objects = values.filter(value => typeOf(value) === 'object') as {[key: string]: Json}[];
    if (objects.length) {
        const keys = [...new Set(objects.flatMap(Object.keys))];
        schema.properties = Object.fromEntries(keys.map(key =>
            [key, inferSchema(objects.filter(item => Object.hasOwn(item, key)).map(item => item[key]))]));
        schema.required = keys.filter(key => objects.every(item => Object.hasOwn(item, key)));
    }
    return schema;
}
export const schemaTypes = (schema: Schema | undefined) => schema ? [schema.type].flat() : [];
export const schemaAt = (schema: Schema | undefined, path: Path): Schema | undefined =>
    path.reduce<Schema | undefined>((current, key) => typeof key === 'number' ? current?.items :
        current?.properties && Object.hasOwn(current.properties, key) ? current.properties[key] : undefined, schema);
/** Whether one value has the declared type. An undeclared property has none to break. */
export function fits(value: Json | undefined, schema: Schema | undefined, required: boolean): boolean {
    if (value === undefined) return !required;
    return !schema || schemaTypes(schema).includes(typeOf(value));
}
/** An empty value of the declared type, for a new row. */
export function emptyValue(schema: Schema | undefined, width = 0): Json {
    switch (schemaTypes(schema)[0]) {
    case 'number': return 0;
    case 'boolean': return false;
    case 'null': return null;
    case 'array': return Array.from({length: width}, () => emptyValue(schema!.items));
    case 'object': return Object.fromEntries(Object.entries(schema!.properties ?? {})
        .filter(([key]) => schema!.required?.includes(key)).map(([key, item]) => [key, emptyValue(item)]));
    default: return '';
    }
}

/** One change to a list. It undoes only while the items it wrote are still there, since the project may be running. */
export interface Splice {index: number; removed: ListItem[]; inserted: ListItem[]}
export const invert = ({index, removed, inserted}: Splice): Splice => ({index, removed: inserted, inserted: removed});
export function applySplice(items: readonly ListItem[], {index, removed, inserted}: Splice, same: Storage['same']): ListItem[] | undefined {
    if (index > items.length || removed.some((item, offset) => index + offset >= items.length || !same(items[index + offset], item))) return;
    return [...items.slice(0, index), ...inserted, ...items.slice(index + removed.length)];
}
