// One call to the live project's API as Test Ada (WHO=a) or Test Bo (WHO=b).
// METHOD, APIPATH and BODY come from the caller; the e-mails and passwords from the run's --env.
var email = WHO === 'a' ? EMAIL_A : EMAIL_B;
var pw = WHO === 'a' ? PW_A : PW_B;
var tok = json(http.post(SUPA_URL + '/auth/v1/token?grant_type=password', {
  headers: { apikey: SUPA_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: email, password: pw })
}).body).access_token;
var opts = {
  method: METHOD,
  headers: { apikey: SUPA_KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=representation' }
};
if (BODY) opts.body = BODY;
var r = http.request(SUPA_URL + APIPATH, opts);
console.log('API ' + WHO + ' ' + METHOD + ' ' + APIPATH + ' -> ' + r.status);
output.api = r.body;
