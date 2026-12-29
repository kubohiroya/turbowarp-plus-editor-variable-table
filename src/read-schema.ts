// SPDX-License-Identifier: MPL-2.0
import type {Schema} from './model.ts';

type Rule = Record<string, unknown>;
const isRule = (value: unknown): value is Rule => typeof value === 'object' && value !== null && !Array.isArray(value);
const types = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];

/** The rules and the words of Named Functions, so a declaration reads the same with that extension and without it. */
function check(rule: Rule, path: string): void {
    const fail = (words: string): never => { throw new Error(path + words); };
    const inner = (value: unknown, at: string) => {
        if (!isRule(value)) throw new Error(`${path}${at} must be a JSON Schema object`);
        check(value, path + at);
    };
    const {type, properties, required, additionalProperties, items} = rule;
    if (type !== undefined) {
        const named = Array.isArray(type) ? type : [type];
        if (!named.length || named.some(name => !types.includes(name as string))) fail('.type must be a supported JSON Schema type or non-empty type array');
    }
    if (properties !== undefined) {
        if (!isRule(properties)) return fail('.properties must be an object');
        for (const [name, child] of Object.entries(properties)) inner(child, `.properties.${name}`);
    }
    if (required !== undefined && (!Array.isArray(required) || required.some(name => typeof name !== 'string'))) fail('.required must be an array of strings');
    if (additionalProperties !== undefined && typeof additionalProperties !== 'boolean') fail('.additionalProperties must be a boolean');
    if (items !== undefined) inner(items, '.items');
    if (rule.enum !== undefined && (!Array.isArray(rule.enum) || !rule.enum.length)) fail('.enum must be a non-empty array');
    for (const key of ['minimum', 'maximum']) if (rule[key] !== undefined && !Number.isFinite(rule[key])) fail(`.${key} must be a finite number`);
    for (const key of ['minLength', 'maxLength', 'minItems', 'maxItems']) {
        const value = rule[key];
        if (value !== undefined && !(Number.isInteger(value) && (value as number) >= 0)) fail(`.${key} must be a non-negative integer`);
    }
    for (const [least, most] of [['minimum', 'maximum'], ['minLength', 'maxLength'], ['minItems', 'maxItems']]) {
        if (rule[least] !== undefined && rule[most] !== undefined && (rule[least] as number) > (rule[most] as number)) fail(`.${least} cannot exceed ${most}`);
    }
}

/**
 * The schema written as JSON in a declaration, or why it is not one. Nothing for text that is no JSON: it is the name
 * of a schema, which only Named Functions knows.
 */
export function readSchema(text: string): {schema: Schema} | {error: string} | undefined {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return /^\s*\{/.test(text) ? {error: 'schema must be valid JSON'} : undefined;
    }
    try {
        if (!isRule(value)) throw new Error('schema must be a JSON object');
        check(value, 'schema');
        return {schema: value as Schema};
    } catch (error) {
        return {error: (error as Error).message};
    }
}
