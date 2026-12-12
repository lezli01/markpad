// TEMPORARY (issue #198): makes the old test build click through its own update.
import { readFileSync, writeFileSync } from "node:fs";
const script = `<script>setInterval(() => {
  const all = [...document.querySelectorAll("button")];
  const text = (t) => all.find((b) => b.textContent.trim() === t);
  const dialog = document.querySelector("dialog[open]");
  if (dialog) {
    const button = [...dialog.querySelectorAll("button")].find((b) => ["Update", "Open download page"].includes(b.textContent.trim()));
    if (button.textContent.trim() !== "Update") new Image().src = "http://127.0.0.1:8765/offered-download-page";
    return button.click();
  }
  if (text("Restart to update")) return text("Restart to update").click();
  const menu = all.find((b) => (b.getAttribute("aria-label") || "").startsWith("Updates: "));
  if (menu && menu.getAttribute("aria-label").includes("is ready") && menu.getAttribute("aria-expanded") === "false") menu.click();
}, 1000)</script>`;
const page = readFileSync("dist/index.html", "utf8");
writeFileSync("dist/index.html", page.replace("</body>", script + "</body>"));
