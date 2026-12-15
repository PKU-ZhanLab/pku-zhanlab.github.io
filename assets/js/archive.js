// Keep every entry readable without JavaScript; reveal the filter once it works.
const bar = document.querySelector(".archive-bar");
const select = bar.querySelector("select");
const entries = [...bar.parentElement.querySelectorAll(".paper, .news-item")];
const yearOf = entry => entry.dataset.group || entry.querySelector("time").textContent.trim();
for (const year of new Set(entries.map(yearOf))) select.add(new Option(year, year));
function update() {
  let count = 0;
  for (const entry of entries) {
    entry.hidden = !!select.value && yearOf(entry) !== select.value;
    if (!entry.hidden) count++;
  }
  const type = entries[0]?.matches(".paper") ? "publication" : "item";
  bar.querySelector("[data-total]").textContent = count + " " + type + (count === 1 ? "" : "s");
}
function revealAnchor() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches(".paper") && target.hidden) {
    select.value = ""; update(); target.scrollIntoView();
  }
}
select.addEventListener("change", update);
window.addEventListener("hashchange", revealAnchor);
window.addEventListener("pageshow", () => { update(); revealAnchor(); });
update();
bar.hidden = false;
