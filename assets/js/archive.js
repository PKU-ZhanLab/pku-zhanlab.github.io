// Keep every entry readable without JavaScript; reveal the filter once it works.
const bar = document.querySelector(".archive-bar");
const yearFilter = bar.querySelector("select:not(.kind-filter)");
const kindFilter = bar.querySelector(".kind-filter");
const search = bar.querySelector("input");
const empty = document.querySelector(".no-results");
const entries = [...bar.parentElement.querySelectorAll(".paper, .news-item")];
const groups = bar.parentElement.querySelectorAll(".paper-group");
const yearOf = entry => entry.dataset.group || entry.querySelector("time").textContent.trim();
const normalize = text => text.trim().toLowerCase().replace(/\s+/g, " ");
const catalog = entries.map(entry => ({
  entry,
  text: normalize(entry.textContent),
  kind: entry.closest(".paper-group")?.dataset.kind,
  year: yearOf(entry)
}));
const years = [...new Set(catalog.map(item => item.year))].sort((a, b) => b - a);
for (const year of years) yearFilter.add(new Option(year, year));
function update() {
  let count = 0;
  const query = normalize(search.value);
  for (const {entry, text, kind, year} of catalog) {
    entry.hidden = (yearFilter.value && year !== yearFilter.value) ||
      (kindFilter?.value && kind !== kindFilter.value) || !text.includes(query);
    if (!entry.hidden) count++;
  }
  for (const group of groups) group.hidden = !group.querySelector(".paper:not([hidden])");
  empty.hidden = count !== 0;
  const type = groups.length ? "record" : "item";
  bar.querySelector("[data-total]").textContent = count + " " + type + (count === 1 ? "" : "s");
}
function clearFilters() {
  yearFilter.value = "";
  if (kindFilter) kindFilter.value = "";
  search.value = "";
  update();
}
function revealAnchor() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.closest(".paper[hidden], .paper-group[hidden]")) {
    clearFilters(); target.scrollIntoView();
  }
}
yearFilter.addEventListener("change", update);
kindFilter?.addEventListener("change", update);
search.addEventListener("input", update);
empty.querySelector("button").onclick = () => { clearFilters(); search.focus(); };
window.addEventListener("hashchange", revealAnchor);
window.addEventListener("pageshow", () => { update(); revealAnchor(); });
update();
bar.hidden = false;
