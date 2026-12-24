// Marks the section being read in the list at the side (wide screens).
var links = [].slice.call(document.querySelectorAll('.rail a'));
var heads = links.map(function (a) { return document.getElementById(a.hash.slice(1)); });
function mark() {
  var now = 0;
  heads.forEach(function (h, i) { if (h.getBoundingClientRect().top < 140) now = i; });
  if (scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 4) now = heads.length - 1;
  links.forEach(function (a, i) { a.classList.toggle('here', i === now); if (i === now) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
}
addEventListener('scroll', mark, { passive: true });
addEventListener('resize', mark);
mark();
