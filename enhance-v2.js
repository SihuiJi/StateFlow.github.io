/* StateFlow project page, trial restyle ("v2"): header behaviour only.
   Loaded after script.js by the pages that tools/build_v2.py writes. The page works without it.
   - .is-scrolled on the header once the page has moved (the bar gets its background);
   - .has-brand once the large title has scrolled under the header (the small brand appears);
   - aria-current on the link of the section that is being read. */
(function () {
  "use strict";

  var header = document.querySelector(".site-header");
  if (!header) return;
  var title = document.querySelector(".paper-name");
  var links = Array.prototype.map.call(header.querySelectorAll('.nav-links a[href^="#"]'), function (a) {
    return { link: a, section: document.getElementById(a.getAttribute("href").slice(1)) };
  }).filter(function (item) { return item.section; });

  /* Runs straight from the scroll event: browsers already send one per frame, and the work is a handful of reads. */
  function update() {
    var bar = header.offsetHeight;
    header.classList.toggle("is-scrolled", window.scrollY > 8);
    header.classList.toggle("has-brand", title ? title.getBoundingClientRect().bottom < bar : window.scrollY > 8);

    // The section being read is the last one whose top has passed a line 40% down the window.
    var line = window.innerHeight * 0.4, current = null;
    links.forEach(function (item) {
      if (item.section.getBoundingClientRect().top <= line) current = item;
    });
    links.forEach(function (item) {
      if (item === current) item.link.setAttribute("aria-current", "true");
      else item.link.removeAttribute("aria-current");
    });
  }
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  update();
})();
