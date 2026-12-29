const isWindows = /Win/i.test(navigator.platform) || /Windows/i.test(navigator.userAgent);
const cmd = document.getElementById("run-cmd");
const note = document.getElementById("os-note");
const copy = document.getElementById("copy-cmd");

if (isWindows) {
  cmd.textContent = "prism.cmd";
  note.textContent = "Windows: prism.cmd. macOS and Linux: ./prism.";
}

copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(cmd.textContent);
    copy.textContent = "Copied";
    setTimeout(() => {
      copy.textContent = "Copy";
    }, 1500);
  } catch {
    copy.textContent = "Select the command";
  }
});
