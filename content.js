/**
 * 双击网页空白处关闭当前标签（防误触）
 * - 只响应无修饰键的左键双击
 * - 忽略链接、按钮、表单、可编辑区域、媒体、SVG 等交互元素
 * - 有文字被选中时不触发（双击选词是常见操作）
 * - 仅注入普通 http/https 页面，chrome:// 等浏览器内置页不生效
 */

const IGNORE_SELECTOR = [
  "a", "button", "input", "textarea", "select", "option", "optgroup",
  "label", "summary", "details", "iframe", "object", "embed", "video",
  "audio", "canvas", "svg", "math",
  "[contenteditable]", "[draggable='true']",
  "[role='button']", "[role='link']", "[role='textbox']",
  "[role='checkbox']", "[role='radio']", "[role='tab']", "[role='menuitem']"
].join(",");

let lastCloseAt = 0;

document.addEventListener("dblclick", (event) => {
  if (event.button !== 0 || event.detail !== 2) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
  for (const node of path) {
    if (node instanceof Element && node.matches(IGNORE_SELECTOR)) return;
  }

  const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
  if (selection && selection.toString().trim() !== "") return;

  const now = Date.now();
  if (now - lastCloseAt < 400) return;
  lastCloseAt = now;

  chrome.runtime.sendMessage({ type: "closeTabOnDblClick" }).catch(() => {});
}, true);
