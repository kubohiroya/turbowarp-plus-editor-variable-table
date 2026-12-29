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

/** How a list holds structured items. */
export interface Storage {
    readonly id: 'json-text' | 'native';
    decode(item: ListItem): Decoded;
    /** `held` is the item that the value replaces, when there is one. */
    encode(value: Json, held?: ListItem): ListItem;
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

const held = new WeakSet<object>();
/**
 * An object or array as a list may hold it. The blocks of Scratch turn values into text to join, compare and look for
 * them; as text it is its JSON, instead of `[object Object]`, which would make all objects equal. That is not saved
 * with the project. It is frozen, since clones and other lists share it.
 */
export function holdValue<T extends Json>(value: T): T {
    if (!isContainer(value) || held.has(value)) return value;
    const copy = Array.isArray(value) ? value.map(holdValue) :
        Object.fromEntries(Object.entries(value).map(([key, part]) => [key, holdValue(part)]));
    Object.defineProperty(copy, Symbol.toPrimitive, {value: asJsonText});
    held.add(copy);
    return Object.freeze(copy) as T;
}
function asJsonText(this: Json) { return JSON.stringify(this); }

/**
 * Plan B: the item is the object or array itself, and text is only ever text. Edits never write into an item, since a
 * clone shares it with its original. Blocks must replace items in the same way: a change made in place could not be
 * told from no change.
 */
export const native: Storage = {
    id: 'native',
    decode: value => ({ok: true, value}),
    encode: value => holdValue(value),
    same: (a, b) => a === b || (isContainer(a) && isContainer(b) && JSON.stringify(a) === JSON.stringify(b))
};

/** Whether an item is an object or an array as JSON text. */
export const holdsJsonText = (item: ListItem | undefined) => {
    if (typeof item !== 'string') return false;
    const read = jsonText.decode(item);
    return read.ok && isContainer(read.value);
};
/** For a list that does not say how it holds its items: each is read as it is, and stays as it was when edited. */
const asHeld = (usual: Storage): Storage => ({
    id: usual.id,
    decode: jsonText.decode,
    encode: (value, item) => (isContainer(item) ? native : holdsJsonText(item) ? jsonText : usual).encode(value),
    same: native.same
});
const heldAsText = asHeld(jsonText), heldAsValues = asHeld(native);
/** What holds new items in such a list: values once it has some and no JSON text, and JSON text otherwise. */
export const guessStorage = (items: readonly ListItem[]): Storage =>
    items.some(isContainer) && !items.some(holdsJsonText) ? heldAsValues : heldAsText;

/** The same list held another way. An item that cannot be read stays as it is. */
export const convert = (items: readonly ListItem[], from: Storage, to: Storage) => items.map(item => {
    const decoded = from.decode(item);
    return decoded.ok ? to.encode(decoded.value) : item;
});

/** What holding a list another way does to its items. */
export interface Switch {
    items: ListItem[];
    /** How many items change. */
    changed: number;
    /** Text that starts as JSON but cannot be read, and stays. */
    unread: number;
    /** Text that is only text now, and would be read as an object or an array afterwards. */
    alike: number;
}
export function switchTo(items: readonly ListItem[], to: Storage['id']): Switch {
    const plan: Switch = {items: [...items], changed: 0, unread: 0, alike: 0};
    items.forEach((item, index) => {
        const text = holdsJsonText(item);
        if (to === 'native' ? !text : item !== null && !isContainer(item)) {
            if (text) plan.alike++;
            else if (to === 'native' && !jsonText.decode(item).ok) plan.unread++;
            return;
        }
        plan.items[index] = to === 'native' ? holdValue(JSON.parse(item as string) as Json) : JSON.stringify(item);
        plan.changed++;
    });
    return plan;
}
/** The change from one list to another of the same length, from the first item that differs to the last. */
export function spliceBetween(before: readonly ListItem[], after: readonly ListItem[]): Splice | undefined {
    const differs = (item: ListItem, index: number) => item !== after[index];
    const index = before.findIndex(differs), end = before.findLastIndex(differs) + 1;
    return index < 0 ? undefined : {index, removed: before.slice(index, end), inserted: after.slice(index, end)};
}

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

/** The columns of the table: the declared properties and then the others as they appear, or the positions of the longest row. */
export function columnKeys(items: readonly Decoded[], kind: Kind, declared?: Schema): (string | number)[] {
    if (kind === 'scalars') return [];
    if (kind === 'matrix' || kind === 'nested') {
        const width = items.reduce((max, item) => item.ok && Array.isArray(item.value) ? Math.max(max, item.value.length) : max, 0) ||
            (items.length ? 0 : (emptyValue(declared) as Json[]).length);
        return Array.from({length: width}, (_, index) => index);
    }
    const keys = new Set<string>(Object.keys(declared?.properties ?? {}));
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

/** The keywords of JSON Schema that the Named Functions extension checks. */
export interface Schema {
    type?: JsonType | 'integer' | (JsonType | 'integer')[];
    items?: Schema;
    properties?: Record<string, Schema>;
    required?: string[];
    additionalProperties?: boolean;
    enum?: Json[];
    const?: Json;
    minimum?: number;
    maximum?: number;
    minLength?: number;
    maxLength?: number;
    minItems?: number;
    maxItems?: number;
}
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
const declaredTypes = (schema: Schema | undefined) => schema?.type === undefined ? [] : [schema.type].flat();
/** The types of the cells a schema allows. An integer is a number here. */
export const schemaTypes = (schema: Schema | undefined): JsonType[] => declaredTypes(schema).map(type => type === 'integer' ? 'number' : type);
const childSchema = (schema: Schema | undefined, key: string | number) => typeof key === 'number' ? schema?.items :
    schema?.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
export const schemaAt = (schema: Schema | undefined, path: Path): Schema | undefined =>
    path.reduce<Schema | undefined>(childSchema, schema);

/** Why a value does not fit: its type, a limit or the allowed values, a missing or undeclared key, or something inside it. */
export type Misfit = 'type' | 'value' | 'missing' | 'undeclared' | 'inside';
const equal = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);
const outside = (size: number, least = -Infinity, most = Infinity) => size < least || size > most;

/** One value against its own schema. What it holds is not looked at. */
function ownMisfit(value: Json, schema: Schema): Misfit | undefined {
    const types = declaredTypes(schema);
    if (types.length && !types.some(type => type === 'integer' ? Number.isInteger(value) : type === typeOf(value))) return 'type';
    return (schema.enum && !schema.enum.some(item => equal(item, value))) || (schema.const !== undefined && !equal(schema.const, value)) ||
        (typeof value === 'number' && outside(value, schema.minimum, schema.maximum)) ||
        (typeof value === 'string' && outside([...value].length, schema.minLength, schema.maxLength)) ||
        (Array.isArray(value) && outside(value.length, schema.minItems, schema.maxItems)) ? 'value' : undefined;
}
function misfitOf(value: Json, schema: Schema | undefined): Misfit | undefined {
    if (!schema) return;
    const own = ownMisfit(value, schema);
    if (own || !isContainer(value)) return own;
    if (!Array.isArray(value) && schema.required?.some(key => !Object.hasOwn(value, key))) return 'inside';
    const entries: [string | number, Json][] = Array.isArray(value) ? value.map((item, index) => [index, item]) : Object.entries(value);
    return entries.some(([key, item]) => childMisfit(item, schema, key)) ? 'inside' : undefined;
}
const childMisfit = (value: Json, parent: Schema, key: string | number): Misfit | undefined =>
    typeof key === 'string' && parent.additionalProperties === false && !childSchema(parent, key) ? 'undeclared' :
        misfitOf(value, childSchema(parent, key));

/**
 * What is wrong at `path` of one item, or nothing. Blocks put numbers and booleans into a list as text, so an item that
 * is such a text fits a schema of that type.
 */
export function misfitAt(item: Json, schema: Schema | undefined, path: Path = []): Misfit | undefined {
    if (!schema) return;
    if (!path.length) {
        const found = misfitOf(item, schema);
        if (found !== 'type' || typeof item !== 'string') return found;
        const read = schemaTypes(schema).filter(type => type === 'number' || type === 'boolean')
            .map(type => parseInput(item, type)).find(value => value !== undefined);
        return read === undefined ? found : misfitOf(read, schema);
    }
    const parent = schemaAt(schema, path.slice(0, -1));
    const key = path[path.length - 1];
    const value = getAt(item, path);
    if (!parent) return;
    if (value === undefined) return typeof key === 'string' && parent.required?.includes(key) ? 'missing' : undefined;
    return childMisfit(value, parent, key);
}
/** An entry of the menu for a cell whose values are declared one by one. `keep` leaves the cell as it is. */
export type Choice = {kind: 'value'; value: Json} | {kind: 'missing'} | {kind: 'keep'};
/**
 * The menu for the value at `path`, and the entry that stands for the value there now. Nothing when the schema does not
 * list the values. A value that is not listed gets an entry of its own, so opening the menu never changes it.
 */
export function choicesAt(item: Json, schema: Schema | undefined, path: Path): {choices: Choice[]; current: number} | undefined {
    const own = schemaAt(schema, path);
    const listed = own?.const !== undefined ? [own.const] : own?.enum;
    if (!listed?.length) return;
    const key = path[path.length - 1];
    const value = getAt(item, path);
    const choices: Choice[] = listed.map(value => ({kind: 'value', value}));
    if (typeof key === 'string' && !schemaAt(schema, path.slice(0, -1))?.required?.includes(key)) choices.push({kind: 'missing'});
    // An item that a block put in as text is the listed number or boolean, as in `misfitAt`.
    const text = !path.length && typeof value === 'string' && !misfitAt(item, schema);
    const current = choices.findIndex(choice => choice.kind === 'missing' ? value === undefined :
        choice.kind === 'value' && value !== undefined && equal(choice.value, value));
    const found = current < 0 && text ? listed.findIndex(choice => String(choice) === value || Number(value) === choice) : current;
    return found < 0 ? {choices: [{kind: 'keep'}, ...choices], current: 0} : {choices, current: found};
}
/** Whether one value has the declared type. An undeclared property has none to break. */
export function fits(value: Json | undefined, schema: Schema | undefined, required: boolean): boolean {
    if (value === undefined) return !required;
    return !schema || !ownMisfit(value, schema);
}
/** What a list without items is going to hold, as its schema says. */
export function schemaKind(schema: Schema | undefined): Kind {
    const type = schemaTypes(schema)[0];
    return type === 'object' ? 'objects' : type !== 'array' ? 'scalars' : schemaTypes(schema!.items)[0] === 'array' ? 'nested' : 'matrix';
}
/** The longest array that a new row gets because of `minItems`. */
const maxNewItems = 1000;
/** An empty value of the declared type, for a new row. */
export function emptyValue(schema: Schema | undefined, width = 0): Json {
    if (schema?.const !== undefined) return schema.const;
    if (schema?.enum?.length) return schema.enum[0];
    switch (schemaTypes(schema)[0]) {
    case 'number': return Math.min(schema!.maximum ?? Infinity, Math.max(schema!.minimum ?? -Infinity, 0));
    case 'boolean': return false;
    case 'null': return null;
    case 'array': return Array.from({length: Math.max(width, Math.min(maxNewItems, schema!.minItems ?? 0))}, () => emptyValue(schema!.items));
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
