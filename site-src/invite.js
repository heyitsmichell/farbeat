// Shows the invite code from the address. Only six letters or digits are accepted.
var m = /^\/i\/([A-Za-z0-9]{6})\/?$/.exec(location.pathname);
if (m) {
  var code = m[1].toUpperCase();
  var shown = document.getElementById('code');
  shown.textContent = code.slice(0, 3) + ' ' + code.slice(3);
  shown.setAttribute('aria-label', code.split('').join(' '));
  document.getElementById('open').href = 'farbeat://i/' + code;
  document.getElementById('has-code').hidden = false;
  document.getElementById('copy').addEventListener('click', function () {
    var said = document.getElementById('said');
    var fail = function () { said.textContent = 'That didn’t copy. Press and hold the code instead.'; };
    if (!navigator.clipboard) return fail();
    navigator.clipboard.writeText(code).then(function () { said.textContent = 'Copied.'; }, fail);
  });
}
