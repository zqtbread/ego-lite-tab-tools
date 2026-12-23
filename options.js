const statusEl = document.getElementById("status");

document.getElementById("restore").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "unmarkAll" }, (res) => {
    const n = res && typeof res.count === "number" ? res.count : 0;
    statusEl.textContent = `已还原 ${n} 条书签。现在可以移除本扩展了。`;
  });
});

document.querySelectorAll("button.copy").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const text = document.getElementById(btn.dataset.tpl).textContent.trim();
    try {
      await navigator.clipboard.writeText(text);
      statusEl.textContent = "已复制查询网址，去浏览器搜索设置里粘贴即可。";
    } catch {
      statusEl.textContent = "复制失败，请手动选中复制。";
    }
  });
});
