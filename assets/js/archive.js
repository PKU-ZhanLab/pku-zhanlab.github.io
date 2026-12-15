// Keep every entry readable without JavaScript; reveal the filter once it works.
const bar = document.querySelector(".archive-bar");
const select = bar.querySelector("select");
const search = bar.querySelector("input");
const empty = document.querySelector(".no-results");
const entries = [...bar.parentElement.querySelectorAll(".paper, .news-item")];
const yearOf = entry => entry.dataset.group || entry.querySelector("time").textContent.trim();
const normalize = text => text.trim().toLowerCase().replace(/\s+/g, " ");
const catalog = entries.map(entry => ({entry, text: normalize(entry.textContent)}));
for (const year of new Set(entries.map(yearOf))) select.add(new Option(year, year));
function update() {
  let count = 0;
  const query = normalize(search.value);
  for (const {entry, text} of catalog) {
    entry.hidden = (!!select.value && yearOf(entry) !== select.value) || !text.includes(query);
    if (!entry.hidden) count++;
  }
  empty.hidden = count !== 0;
  const type = entries[0]?.matches(".paper") ? "publication" : "item";
  bar.querySelector("[data-total]").textContent = count + " " + type + (count === 1 ? "" : "s");
}
function clearFilters() {
  select.value = "";
  search.value = "";
  update();
}
function revealAnchor() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches(".paper") && target.hidden) {
    clearFilters(); target.scrollIntoView();
  }
}
select.addEventListener("change", update);
search.addEventListener("input", update);
empty.querySelector("button").onclick = () => { clearFilters(); search.focus(); };
window.addEventListener("hashchange", revealAnchor);
window.addEventListener("pageshow", () => { update(); revealAnchor(); });
update();
bar.hidden = false;
