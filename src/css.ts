// SPDX-License-Identifier: MPL-2.0
/** Inside the content rather than on the page, so it follows the content into a separate window. */
export const css = `.tw-variable-table{color-scheme:var(--color-scheme,light);--bg:light-dark(#fff,var(--ui-white,#111));--ink:light-dark(#233853,var(--text-primary,#eee));--soft:light-dark(#4d6078,#b4bdc8);
    --line:light-dark(#dde2e8,#3a3a3a);--zone:light-dark(#f5f6f8,#202227);--list:#ff661a;--deep:light-dark(#b83c00,#ff9a66);--pick:light-dark(#fff0e7,#3a2519);--bad:light-dark(#c4142f,#ff8095);
    flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,sans-serif;text-align:start}
.tw-variable-table--notice{flex:none}
.tw-variable-table,.tw-variable-table *{box-sizing:border-box;min-width:0}
.tw-variable-table :is(button,input,select){margin:0;font:inherit;color:inherit}
.tw-variable-table button{cursor:pointer;min-height:36px;padding:0 10px;border:1px solid var(--line);border-radius:6px;background:var(--bg);white-space:nowrap}
.tw-variable-table button:disabled{opacity:.4;cursor:default}
.tw-variable-table :focus-visible{outline:2px solid var(--list);outline-offset:-2px}
.tw-variable-table :is(input,select){font-size:16px;min-height:34px;border:1px solid var(--soft);border-radius:5px;background:var(--bg);padding:0 8px}
.tw-variable-table .notice,.tw-variable-table .conflict{margin:0;padding:8px 16px;background:var(--pick);border-bottom:1px solid var(--line);font-size:14px}.tw-variable-table .conflict{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.tw-variable-table>*{flex-shrink:0}.tw-variable-table .bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 16px}.tw-variable-table .kind{flex:1 1 auto;color:var(--soft);font-size:14px}
.tw-variable-table .switch{display:flex}.tw-variable-table .switch button:first-child{border-radius:6px 0 0 6px}.tw-variable-table .switch button:last-child{border-radius:0 6px 6px 0;border-inline-start:0}.tw-variable-table .switch [aria-pressed=true]{background:var(--ink);color:var(--bg)}
.tw-variable-table .search{display:flex;align-items:center;gap:8px;padding:0 16px 8px;font-size:14px;color:var(--soft)}.tw-variable-table .search input{flex:0 1 240px;color:var(--ink)}
.tw-variable-table .grid{flex:1 1 0;min-height:160px;overflow:auto;border-block:1px solid var(--line);position:relative}
.tw-variable-table .head{position:sticky;top:0;z-index:2;display:flex;background:var(--zone);border-bottom:1px solid var(--line)}
.tw-variable-table .head .cell{position:relative;padding:0;font-weight:600}.tw-variable-table .head button{display:flex;align-items:center;gap:4px;width:100%;height:100%;border:0;border-radius:0;background:none;padding:0 10px}
.tw-variable-table .head button span{overflow:hidden;text-overflow:ellipsis}.tw-variable-table .head i{font-style:normal;font-size:11px;color:var(--deep)}
.tw-variable-table .resize{position:absolute;inset-block:0;inset-inline-end:0;width:10px;cursor:col-resize;touch-action:none}
.tw-variable-table .row{position:absolute;top:0;left:0;display:flex;border-bottom:1px solid var(--line)}.tw-variable-table .row.on,.tw-variable-table .node.on{background:var(--pick)}
.tw-variable-table .cell{flex:none;display:flex;align-items:center;height:40px;padding:0 10px;border-inline-end:1px solid var(--line);white-space:nowrap}.tw-variable-table .row .cell{height:39px;cursor:cell}
.tw-variable-table .num{position:sticky;left:0;z-index:1;justify-content:flex-end;background:var(--zone);color:var(--soft);font-variant-numeric:tabular-nums}.tw-variable-table .row.on .num{background:var(--list);color:#231000}.tw-variable-table .head .num{padding:0 10px}
.tw-variable-table .v{overflow:hidden;text-overflow:ellipsis;white-space:pre}.tw-variable-table .v.number{margin-inline-start:auto;font-variant-numeric:tabular-nums}.tw-variable-table .leaf .v.number{margin:0}
.tw-variable-table .v.null,.tw-variable-table .v.missing{color:var(--soft);font-size:13px}.tw-variable-table .v.box{padding:0 8px;border-radius:4px;background:var(--zone);border:1px solid var(--line);color:var(--deep);font-weight:600}.tw-variable-table .v.boolean{color:var(--deep)}
.tw-variable-table .bad{box-shadow:inset 0 -3px var(--bad)}.tw-variable-table em{flex:none;margin-inline-end:8px;font-style:normal;font-size:13px;color:var(--bad)}
.tw-variable-table .cell.editing{overflow:visible;padding:0;z-index:3;position:relative}
.tw-variable-table .editbox{display:flex;align-items:center;gap:4px;padding:2px;background:var(--bg);border:2px solid var(--list);border-radius:6px;position:relative}.tw-variable-table .cell .editbox{position:absolute;left:0;top:-3px;width:max(100%,260px)}
.tw-variable-table .editbox [data-value],.tw-variable-table .fixed{flex:1 1 120px;width:100px}.tw-variable-table .fixed{padding:0 8px;color:var(--soft)}.tw-variable-table .editbox select:last-of-type{flex:0 0 auto;font-size:14px;padding:0 2px}.tw-variable-table .editbox select.choice:last-of-type{flex:1 1 120px;font-size:16px;padding:0 8px}.tw-variable-table [aria-invalid=true]{border-color:var(--bad)}
.tw-variable-table .error{color:var(--bad);font-size:13px}.tw-variable-table .editbox .error{position:absolute;top:100%;left:0;padding:2px 8px;background:var(--bg);border:1px solid var(--bad);border-radius:4px;white-space:nowrap}
.tw-variable-table .empty{padding:16px;color:var(--soft)}
.tw-variable-table .node{position:absolute;top:0;left:0;right:0;height:40px;display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--line);padding-inline-end:8px}
.tw-variable-table .node button{border:0;background:none}.tw-variable-table .fold{flex:none;width:32px;padding:0!important;font-size:11px;text-align:center;color:var(--soft)}.tw-variable-table .key{flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;font-weight:600}.tw-variable-table .key.at{color:var(--soft);font-weight:400;font-variant-numeric:tabular-nums}
.tw-variable-table .leaf{flex:1;display:flex;align-items:center;overflow:hidden;text-align:start;padding:0 8px}.tw-variable-table .tool{flex:none;width:40px;padding:0;color:var(--soft);font-size:18px}
.tw-variable-table .addkey{display:flex;align-items:center;gap:4px}.tw-variable-table .addkey input{width:120px}
.tw-variable-table .picked{display:flex;align-items:center;gap:4px;margin-inline-start:auto;font-size:14px}
.tw-variable-table .raw{display:flex;gap:10px;padding:6px 16px;background:var(--zone);border-top:1px solid var(--line);font-size:13px}.tw-variable-table .raw b{flex:none}.tw-variable-table code,.tw-variable-table pre{font:13px/1.5 ui-monospace,Menlo,monospace}.tw-variable-table .raw code{overflow-x:auto;white-space:nowrap}
.tw-variable-table .schema{flex:none;max-height:45%;overflow:auto;padding:8px 16px;border-top:1px solid var(--line);font-size:14px}.tw-variable-table .schema summary{display:list-item;cursor:pointer;min-height:28px}.tw-variable-table .schema p{margin:4px 0 8px;font-size:14px}.tw-variable-table .schema pre{overflow-x:auto}
.tw-variable-table .schema:has(.make){max-height:70%}.tw-variable-table .make{padding:8px 12px;border:1px solid var(--line);border-radius:6px;background:var(--zone)}.tw-variable-table .make dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 8px}.tw-variable-table .make dt{color:var(--soft)}.tw-variable-table .make :is(dd,ul){margin:0}.tw-variable-table .make ul{padding-inline-start:20px}.tw-variable-table .make code{overflow-wrap:anywhere}
.tw-variable-table .actions{display:flex;flex-wrap:wrap;gap:8px}.tw-variable-table .main{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.tw-variable-table :is(code,pre){font:13px/1.5 ui-monospace,Menlo,monospace}
`;
