const menuButton = document.querySelector(".menu-toggle");
const menuDrawer = document.querySelector(".menu-drawer");

function setMenuOpen(isOpen) {
    menuButton.setAttribute("aria-expanded", String(isOpen));
    menuButton.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    menuDrawer.classList.toggle("is-open", isOpen);
    menuDrawer.setAttribute("aria-hidden", String(!isOpen));

    if (isOpen) {
        menuDrawer.removeAttribute("inert");
    } else {
        menuDrawer.setAttribute("inert", "");
    }
}

menuButton.addEventListener("click", () => {
    setMenuOpen(menuButton.getAttribute("aria-expanded") !== "true");
});

menuDrawer.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenuOpen(false));
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
        setMenuOpen(false);
        menuButton.focus();
    }
});

document.addEventListener("click", (event) => {
    if (
        menuButton.getAttribute("aria-expanded") === "true"
        && !menuButton.contains(event.target)
        && !menuDrawer.contains(event.target)
    ) {
        setMenuOpen(false);
    }
});
