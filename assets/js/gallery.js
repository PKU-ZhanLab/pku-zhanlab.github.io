const dialog = document.querySelector(".gallery");
const preview = dialog.querySelector("img");
dialog.querySelector("button").onclick = () => dialog.close();
dialog.addEventListener("click", event => {
  if (event.target === dialog) dialog.close();
});
for (const photo of document.querySelectorAll(".team-photo-stage img")) {
  const button = document.createElement("button");
  button.type = "button";
  button.title = "Enlarge photo";
  button.setAttribute("aria-haspopup", "dialog");
  photo.replaceWith(button);
  button.append(photo);
  button.insertAdjacentHTML("beforeend", '<svg class="icon" aria-hidden="true"><use href="/assets/vendor/icons.svg#Maximize"/></svg>');
  button.onclick = () => {
    preview.src = photo.src;
    preview.alt = photo.alt;
    dialog.showModal();
  };
}
