document.getElementById("restore").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "unmarkAll" }, (res) => {
    const n = res && typeof res.count === "number" ? res.count : 0;
    document.getElementById("status").textContent = `已还原 ${n} 条书签。现在可以移除本扩展了。`;
  });
});
