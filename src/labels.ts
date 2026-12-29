// SPDX-License-Identifier: MPL-2.0
import type {JsonType, Kind} from './model.ts';

const ja = {
    types: {string: '文字列', number: '数値', boolean: '真偽', null: 'null', object: 'オブジェクト', array: '配列', missing: 'キーなし'} as Record<JsonType | 'missing', string>,
    kinds: {objects: 'オブジェクトのリスト', matrix: '2次元配列', nested: '多次元配列', scalars: 'リスト', mixed: '種類の混ざったリスト'} as Record<Kind, string>,
    emptyText: '空の文字列', syntax: 'JSONとして読めない', precision: '桁の大きい数', type: '種類', value: '値',
    choose: '選んでください', otherValue: 'ほかの値を入力…', notListed: (value: string) => `${value}（選択肢にない値）`, typed: (value: string, type: string) => `${value}（${type}）`,
    notNumber: '数値として読めません', notBoolean: 'true か false を選んでください', nameNeeded: '名前を入れてください', nameTaken: 'すでにあります',
    changed: (item: number) => `編集中に、${item}番目の項目が変わりました。今の値：`, overwrite: '入力した値で上書き', keep: '今の値を残す',
    filter: '絞り込み', filterHint: '値やキー名', found: (count: number) => `${count}件`,
    sort: (name: string) => `「${name}」で並べて表示（リストの順番は変わりません）`,
    item: (item: number, path: string) => `${item}番目 ${path}`, mismatch: (type: string) => `宣言した型と合いません（${type}）`,
    misfits: {value: '宣言した範囲や許可する値に入っていません', missing: '必須のキーがありません', undeclared: '宣言にないキーです', inside: 'この中に、宣言と合わない値があります'},
    empty: '項目がありません。「行を追加」で始めます。',
    fold: (key: string, open: boolean) => `${key} を${open ? '閉じる' : '開く'}`, addTo: (key: string) => `${key} に追加`, removeKey: (key: string) => `${key} を削除`,
    addElement: '要素を追加', addKey: 'キーを追加', keyName: 'キー名', add: '追加', remove: '削除',
    view: '表示', table: '表', tree: 'ツリー', count: (count: number) => `${count.toLocaleString()}項目`, undo: '元に戻す', redo: 'やり直す',
    addRow: '行を追加', addColumn: '列を追加', columnName: '列の名前', nth: (item: number) => `${item}番目`,
    up: (item: number) => `${item}番目を上へ`, down: (item: number) => `${item}番目を下へ`, removeItem: (item: number) => `${item}番目を削除`,
    raw: '変数に入る項目', emptyRaw: '（空の文字列）',
    unread: (reason: string) => `読み取れないため、中身から推定した型を表示しています（${reason}）`,
    needsNamedFunctions: '拡張「Named Functions」を追加してください',
    schema: '型の宣言：', declared: '宣言あり', undeclared: 'なし（中身から推定）',
    declaredHelp: '宣言と合わない値に印を付けます。新しい行は、必須のキーを空の値で作ります。', undeclaredHelp: '宣言すると、合わない値に印が付きます。',
    declare: '推定した型で宣言する', undeclare: '宣言をやめる',
    notApplied: '対象の項目がプログラムで変わったため、変更できませんでした。', notUndone: '対象の項目がプログラムで変わったため、戻せませんでした。',
    full: 'リストの項目は200,000個までです。'
};
export type Labels = typeof ja;
const en: Labels = {
    types: {string: 'Text', number: 'Number', boolean: 'Boolean', null: 'null', object: 'Object', array: 'Array', missing: 'No key'},
    kinds: {objects: 'List of objects', matrix: '2D array', nested: 'Nested array', scalars: 'List', mixed: 'Mixed list'},
    emptyText: 'empty text', syntax: 'Not JSON', precision: 'Too many digits', type: 'Type', value: 'Value',
    choose: 'Choose', otherValue: 'Enter another value…', notListed: value => `${value} (not one of the choices)`, typed: (value, type) => `${value} (${type})`,
    notNumber: 'Not a number', notBoolean: 'Choose true or false', nameNeeded: 'Enter a name', nameTaken: 'Already exists',
    changed: item => `Item ${item} changed while you were editing. Value now: `, overwrite: 'Overwrite with mine', keep: 'Keep the current value',
    filter: 'Filter', filterHint: 'Value or key', found: count => `${count} found`,
    sort: name => `Show in order of ${name} (the list itself keeps its order)`,
    item: (item, path) => `Item ${item} ${path}`, mismatch: type => `Does not fit the declared type (${type})`,
    misfits: {value: 'Outside the declared limits or allowed values', missing: 'A required key is missing', undeclared: 'This key is not declared', inside: 'Something inside does not fit the declared type'},
    empty: 'No items. Start with “Add row”.',
    fold: (key, open) => `${open ? 'Collapse' : 'Expand'} ${key}`, addTo: key => `Add to ${key}`, removeKey: key => `Delete ${key}`,
    addElement: 'Add element', addKey: 'Add key', keyName: 'Key name', add: 'Add', remove: 'Delete',
    view: 'View', table: 'Table', tree: 'Tree', count: count => count === 1 ? '1 item' : `${count.toLocaleString()} items`, undo: 'Undo', redo: 'Redo',
    addRow: 'Add row', addColumn: 'Add column', columnName: 'Column name', nth: item => `Item ${item}`,
    up: item => `Move item ${item} up`, down: item => `Move item ${item} down`, removeItem: item => `Delete item ${item}`,
    raw: 'Item in the variable', emptyRaw: '(empty text)',
    unread: reason => `Not read, so the type is guessed from the items (${reason})`,
    needsNamedFunctions: 'add the Named Functions extension',
    schema: 'Declared type: ', declared: 'yes', undeclared: 'none (guessed from the items)',
    declaredHelp: 'Values that do not fit are marked. A new row gets its required keys with empty values.', undeclaredHelp: 'Declare the type to mark the values that do not fit.',
    declare: 'Declare the guessed type', undeclare: 'Remove the declaration',
    notApplied: 'Not changed: the project changed this item first.', notUndone: 'Not undone: the project changed this item since.',
    full: 'A list holds up to 200,000 items.'
};
export const labels = (japanese: boolean): Labels => japanese ? ja : en;
