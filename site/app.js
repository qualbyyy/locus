(() => {
  // OS Download Tabs
  const osTabs = document.querySelectorAll(".os-tab");
  const osPanels = document.querySelectorAll("[data-os-panel]");

  function selectOs(os) {
    osTabs.forEach((tab) => {
      const active = tab.dataset.os === os;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    osPanels.forEach((panel) => {
      panel.classList.toggle("is-hidden", panel.dataset.osPanel !== os);
    });
  }

  if (osTabs.length > 0 && osPanels.length > 0) {
    osTabs.forEach((tab) => {
      tab.addEventListener("click", () => selectOs(tab.dataset.os));
    });

    if (/Win/i.test(navigator.platform || navigator.userAgent)) {
      selectOs("windows");
    }
  }

  const btnCopyCli = document.getElementById("btn-copy-cli");
  const cliCommand = document.getElementById("cli-command");
  if (btnCopyCli && cliCommand) {
    btnCopyCli.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cliCommand.textContent.trim());
        btnCopyCli.textContent = "Скопировано";
        setTimeout(() => {
          btnCopyCli.textContent = "Копировать команду";
        }, 1800);
      } catch {
        btnCopyCli.textContent = "Выделите вручную";
      }
    });
  }
})();
