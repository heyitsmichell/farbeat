# Builds ../site (the folder uploaded to Cloudflare) from the words below.  Run:  python site-src/build.py
# Design: Figma "02 · Next", section E. Voice: the maker is one person, so "I" for them and "Farbeat" for the app, never "we".
import os, re, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'site')
EMAIL = 'farbeat.app@gmail.com'
MAIL = f'<a href="mailto:{EMAIL}">{EMAIL}</a>'
APPLIES = 'Applies from 28 December 2026.'


def mochi(color, cls=''):
    return (f'<svg viewBox="13 11 104 93" aria-hidden="true"{cls and f" class={chr(34)}{cls}{chr(34)}"}><path d="M15.17 78C15.17 36.83 39 13 65 13s49.83 23.83 49.83 65c0 17.33-15.16 23.83-49.83 23.83S15.17 95.33 15.17 78Z" fill="{color}" stroke="#3B2A2F" stroke-width="2.6"/>'
            '<ellipse cx="45.5" cy="34.7" rx="13" ry="7.6" transform="rotate(-24 45.5 34.7)" fill="#fff" opacity=".7"/>'
            '<g fill="#F28CA6" opacity=".55"><ellipse cx="39" cy="75.8" rx="8.7" ry="4.9"/><ellipse cx="91" cy="75.8" rx="8.7" ry="4.9"/></g>'
            '<g fill="#3B2A2F"><circle cx="49.8" cy="62.8" r="4.3"/><circle cx="80.2" cy="62.8" r="4.3"/></g><g fill="#fff"><circle cx="51.5" cy="61.2" r="1.4"/><circle cx="81.8" cy="61.2" r="1.4"/></g>'
            '<path d="M57.4 73.7q3.8 4.3 7.6 0q3.8 4.3 7.6 0" fill="none" stroke="#3B2A2F" stroke-width="2.4" stroke-linecap="round"/></svg>')


PINK, YELLOW = '#FBC9D5', '#FFE7A8'
HEART = '<svg viewBox="0 0 26 24" aria-hidden="true"{}><path d="m13 23.35-1.73-1.53C5.2 16.36 1.08 12.65 1.08 8.07c0-3.7 2.93-6.65 6.61-6.65 2.06 0 4.01.98 5.31 2.51a7 7 0 0 1 5.31-2.51c3.68 0 6.61 2.94 6.61 6.65 0 4.58-4.12 8.3-10.19 13.75L13 23.35Z" fill="#C2456A"/></svg>'


def page(name, title, desc, body, extra=''):
    html = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#FFF7F1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#221A2E" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/icon.png">
<link rel="preload" href="/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/nunito-600.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">{extra}
</head>
<body>
<header><a href="/">{mochi(PINK)}{mochi(YELLOW)}Farbeat</a></header>
<main>
{body.strip()}
</main>
<footer>
<nav aria-label="More pages"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/delete-account">Delete your account</a><a href="/help">Help</a></nav>
<p class="muted">Farbeat is made by Michell Tan Shiqi in Singapore.<br>{MAIL}</p>
</footer>
</body>
</html>
'''
    assert '\u2014' not in html, name
    text = re.sub(r'<[^>]+>', ' ', html)
    bad = [w for w in re.findall(r"\b(?:we|us|our|ours)\b(?:’\w+)?", text, re.I) if w != 'we' or 'How do we pair' not in text]
    assert not bad, (name, bad)
    write(name, html)


def write(name, s):
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(s)


def slug(s):
    return re.sub(r'[^a-z]+', '-', s.lower().replace('’', '')).strip('-')


def legal(name, title, desc, short, sections, intro=''):
    names = [s[0] for s in sections]
    assert all(target in names for _, target in short), name
    items = ''.join(f'<li><a href="#{slug(n)}">{n}</a></li>' for n in names)
    rail = ''.join(f'<a href="#{slug(n)}">{n}</a>' for n in names)
    lines = ''.join(f'<p>{say}<br><a href="#{slug(to)}">{to}</a></p>\n' for say, to in short)
    text = '\n'.join(f'<h2 id="{slug(n)}">{n}</h2>\n{b.strip()}' for n, b in sections)
    page(name, f'{title} · Farbeat', desc, f'''
<div class="legal">
<div class="rail"><nav aria-label="On this page"><p class="muted">On this page</p>{rail}</nav></div>
<article>
<h1>{title}</h1>
<p class="muted small">{APPLIES}</p>
<section class="card short" aria-label="In short"><h2>In short</h2>
{lines}</section>
<details class="toc"><summary>On this page</summary><ul>{items}</ul></details>
{intro}{text}
</article>
</div>''', '\n<script src="/contents.js" defer></script>')


os.makedirs(os.path.join(OUT, 'fonts'), exist_ok=True)
for f in ('style.css', 'invite.js', 'contents.js', 'icon.png'):
    shutil.copy(os.path.join(HERE, f), OUT)
for f in os.listdir(os.path.join(HERE, 'fonts')):
    shutil.copy(os.path.join(HERE, 'fonts', f), os.path.join(OUT, 'fonts'))

page('index.html', 'Farbeat, for couples living apart', 'A tiny private place for two people who live apart.', f'''
<div class="hero">
<div class="skies" role="img" aria-label="Your sky at 2:10 in the afternoon, and theirs at 9:10 at night"><div class="sky a"><span class="sun"></span>{mochi(YELLOW)}<span>You · 2:10 pm</span></div><div class="sky b"><span class="moon"></span><span class="star s1"></span><span class="star s2"></span><span class="star s3"></span><span class="star s4"></span>{mochi(PINK)}<span>Them · 9:10 pm</span></div>{HEART.format('')}</div>
<div class="words"><h1>Close, even far&nbsp;apart</h1>
<p class="lead">Farbeat is a tiny private place for two people who live apart. See their sky, send a heart and count down to your next visit.</p>
<p><strong>Coming to iPhone and Android.</strong></p></div>
</div>
<div class="tiles">
<div class="note day"><h3>See their day</h3><p>Their local time, their sky and how they feel, before you message.</p></div>
<div class="note blush"><h3>Leave something small</h3><p>A tap, a letter, a voice note or a little video for when they wake up.</p></div>
<div class="note butter"><h3>Plan what’s next</h3><p>Date nights from two homes, and every visit with its countdown.</p></div>
</div>
<div class="ask"><h2>What Farbeat asks for, and why</h2>
<div><p>An email address or Google account, so your space opens only for you. The camera, microphone and photos only when you use them. No ads, and your information is never sold.</p>
<p><a href="/privacy">Read the privacy policy</a></p></div></div>''')

legal('privacy.html', 'Privacy policy', 'What Farbeat collects, why, who can see it, and how to delete it.', [
    ('What you share is for your person, not the public.', 'Who can see it'),
    ('No ads, no selling your information, no tracking.', 'Why it’s used'),
    ('Farbeat doesn’t read your location or your contacts.', 'What Farbeat collects'),
    ('Download your things or delete your account, in the app.', 'Your choices and rights'),
], [
    ('Who runs Farbeat', f'''
<p>I’m Michell Tan Shiqi, and I make and run Farbeat on my own, from Singapore. On this page, “I” and “me” mean me. I’m also the person responsible for data protection. For anything about your privacy, write to {MAIL}.</p>'''),
    ('What Farbeat collects', '''
<p>Most of it comes straight from you, when you type, record, choose or tap something. Some comes from your phone while you use the app, and some from Google, or from the store you buy from.</p>
<ul>
<li><strong>Your account:</strong> your email address. If you sign in with Google, Google also gives Farbeat your name, your profile picture’s address and an ID number for your Google account. They’re used only to sign you in. Farbeat never sees your Google password. If you choose a password for Farbeat, it’s stored scrambled, so nobody can read it.</li>
<li><strong>Your profile:</strong> the name you choose, your time zone and your sleep hours. Dates such as a birthday or anniversary only if you add them.</li>
<li><strong>What you make and share:</strong> moods, taps, answers, letters, voice notes, drawings, photos, little videos, wishes, lists, games, date plans and visits, including any travel details or savings amounts you type in.</li>
<li><strong>Your places:</strong> the city you choose for yourself and the places you add to your map. You pick them from a list. Farbeat doesn’t read your location, and you can hide your city or remove a place any time.</li>
<li><strong>From your phone:</strong> an address for sending you notifications, your settings, and basic details such as the phone model, system and app version.</li>
<li><strong>Purchases:</strong> whether you have Farbeat Pro, which plan, and when it ends. Apple or Google takes the payment, so Farbeat never sees your card.</li>
<li><strong>Crashes and speed:</strong> technical reports when something breaks or is slow.</li>
<li><strong>Safety:</strong> who you blocked, and what you send when you report something, including a copy of the reported item.</li>
</ul>
<p>The camera, microphone and photos are used only when you choose to film, record or pick something. Farbeat doesn’t read your location or your contacts.</p>'''),
    ('Why it’s used', '''
<ul>
<li>To run Farbeat for the two of you, which is what you ask for when you sign up.</li>
<li>To send the notifications you allow. You can turn them off at any time.</li>
<li>To keep people safe, stop misuse and fix problems.</li>
<li>To see which features are used, by counting them. The counts never include what you wrote, recorded or drew.</li>
<li>To follow the law.</li>
</ul>
<p>There are no ads. Your information is never sold, shared for advertising, or used to track you across other apps and websites.</p>'''),
    ('Who can see it', '''
<p><strong>Your person</strong> sees what you share with them, your name, your local time, and what your settings allow. They can keep or copy what you send them.</p>
<p><strong>I</strong> don’t look through your private things. What you share isn’t end-to-end encrypted, so it is technically possible for me to open it. I do that only when someone reports an item, when you ask me for help with it, or when the law requires it.</p>
<p><strong>Companies that help run Farbeat</strong> handle only what their job needs:</p>
<ul>
<li><strong>Supabase:</strong> accounts, database and files, stored in Mumbai, India.</li>
<li><strong>Expo, Google and Apple:</strong> delivering notifications and app updates.</li>
<li><strong>RevenueCat, Apple and Google:</strong> Farbeat Pro.</li>
<li><strong>Google:</strong> signing in, if you choose it.</li>
<li><strong>Sentry:</strong> crash and speed reports.</li>
<li><strong>MET Norway:</strong> the weather, if you turn it on. It gets a rounded city position, never who it belongs to.</li>
<li><strong>Cloudflare:</strong> checking that a person, not a robot, asks for a sign-in code, and hosting this website.</li>
<li><strong>YouTube:</strong> when the two of you listen to music together, videos play in YouTube’s own player, and <a href="https://policies.google.com/privacy">Google’s privacy policy</a> applies there.</li>
</ul>
<p>The companies that handle your information for Farbeat must protect it at least as well as this policy promises. Some of them work in other countries, including India and the United States, and the same protection applies there.</p>'''),
    ('How long it’s kept', '''
<ul>
<li><strong>While you use Farbeat:</strong> until you delete it or your account.</li>
<li><strong>Little videos:</strong> 30 days after they’re watched, unless one of you keeps them.</li>
<li><strong>If you unpair:</strong> your shared space closes. Shared memories stay readable for both of you for 30 days, then they’re deleted. If one of you blocks the other, each of you sees only your own from then on.</li>
<li><strong>If you delete your account:</strong> see <a href="/delete-account">Delete your account</a>.</li>
<li><strong>Safety reports:</strong> for as long as they’re needed to deal with the problem and keep people safe. The copy of a reported photo, video or voice note is deleted 30 days after the report is dealt with, and after 180 days at the latest, even if its sender deletes it or their account.</li>
<li><strong>Purchase records:</strong> for as long as tax and accounting rules require.</li>
</ul>'''),
    ('Your choices and rights', f'''
<ul>
<li><strong>Download:</strong> Settings, then “Download my data”.</li>
<li><strong>Correct:</strong> change your name, hours and most things you made in the app.</li>
<li><strong>Delete:</strong> Settings, then “Delete account”, or <a href="/delete-account">without the app</a>.</li>
<li><strong>Change your mind:</strong> turn off notifications, camera, microphone or photos in your phone’s settings at any time.</li>
<li><strong>Ask me:</strong> write to {MAIL} to see, correct or delete what Farbeat holds about you, to take back your consent, or to object to how it’s used. I aim to answer within 30 days, and may first check that it’s really you.</li>
</ul>
<p>If you’re not happy with my answer, you can complain to Singapore’s Personal Data Protection Commission, or to the data protection authority where you live.</p>'''),
    ('Keeping it safe', '''
<p>Information travels over encrypted connections, files are private, and each couple can reach only their own space. No service can promise perfect safety. If something goes wrong that could seriously harm you, I’ll tell you and the authorities as the law requires.</p>'''),
    ('Age', '''
<p>Farbeat is for adults, 18 and over. If you think someone younger is using it, tell me and I’ll remove the account.</p>'''),
    ('Changes', '''
<p>If something important changes, you’ll be told in the app or by email before it applies.</p>'''),
])

legal('terms.html', 'Terms of use', 'The agreement for using Farbeat.', [
    ('Farbeat is for adults, 18 and over.', 'Who can use Farbeat'),
    ('What you make stays yours.', 'What you share stays yours'),
    ('No threats, no pressure, no sharing without consent.', 'Be kind and be safe'),
    ('Pro renews until you cancel it in your app store.', 'Farbeat Pro'),
], [
    ('Who can use Farbeat', '''
<p>You must be 18 or over. Keep your email or Google account safe, because anyone who can open it may be able to open your Farbeat.</p>
<p>You may use Farbeat on phones you own or control, for yourself, as the rules of the store you got it from allow. You can’t sell it, copy it or pass it on.</p>'''),
    ('What you share stays yours', '''
<p>You own what you make. You let me store it, copy it and show it to you and your person, only so that Farbeat can work. Share only what you have the right to share.</p>'''),
    ('Be kind and be safe', '''
<p>Farbeat has no tolerance for abuse. Don’t use it to:</p>
<ul>
<li>threaten, harass, control or follow someone, or pressure them to stay;</li>
<li>share intimate pictures or recordings of anyone without their consent;</li>
<li>share anything sexual involving someone under 18, or anything else that is illegal;</li>
<li>pretend to be someone else, send spam, or break into or overload the service.</li>
</ul>
<p>You can report an item or a person, block them, or leave at any time in the app. I read the reports myself, and may remove content or close accounts. If you’re in danger, call your local emergency number.</p>'''),
    ('Farbeat Pro', '''
<ul>
<li>One Pro plan covers both of you. The price is shown before you pay, and Apple or Google charges the person who buys it.</li>
<li>Monthly and yearly plans renew by themselves unless you cancel at least 24 hours before the period ends. Cancel in your App Store or Google Play subscriptions. Deleting the app or your account doesn’t cancel a plan.</li>
<li>If there is a free trial, it becomes a paid plan when it ends, unless you cancel in time.</li>
<li>A lifetime purchase is paid once and lasts for as long as Farbeat is offered.</li>
<li>If you unpair, Pro stays with the person who paid.</li>
<li>Refunds are handled by Apple or Google under their rules and your local law.</li>
</ul>'''),
    ('Other services', '''
<p>Music is played by YouTube, so <a href="https://www.youtube.com/t/terms">YouTube’s terms</a> apply when you use it. I’m not responsible for services I don’t run.</p>'''),
    ('What I can’t promise', '''
<p>I work hard on Farbeat, but it can fail, be late or change. Don’t rely on it for emergencies, travel times or as the only copy of something precious.</p>
<p>As far as the law allows, Farbeat is provided as it is, I’m not responsible for indirect losses, and the most I owe you is what you paid for Farbeat in the last 12 months. Nothing here limits rights you have by law, or my responsibility where the law doesn’t let me limit it.</p>'''),
    ('Ending', '''
<p>You can stop at any time and <a href="/delete-account">delete your account</a>. I may pause or close an account that breaks these terms. If Farbeat ever closes, I’ll tell you ahead of time where I can, so you can download your things.</p>'''),
    ('Changes and law', '''
<p>If these terms change in an important way, you’ll be told before it applies. Singapore law applies, and Singapore courts decide disputes, unless the law where you live gives you other rights.</p>'''),
    ('If you got Farbeat from Apple', '''
<ul>
<li>This agreement is between you and me, not Apple. I’m responsible for Farbeat and what’s in it.</li>
<li>You may use it on Apple devices you own or control, as the App Store’s usage rules allow, including through Family Sharing where it’s offered.</li>
<li>I look after support and maintenance. Apple has no duty to do that.</li>
<li>If Farbeat doesn’t meet a warranty that applies, you can tell Apple, and Apple will refund what you paid for the app. Beyond that, as far as the law allows, Apple has no other warranty duty.</li>
<li>Claims about Farbeat, such as product liability, legal requirements, consumer protection or privacy, are for me to deal with, not Apple. So are claims that Farbeat copies someone’s work.</li>
<li>You confirm that you’re not in a country under a United States government embargo or listed by it as supporting terrorism, and that you’re not on a United States list of restricted people.</li>
<li>Follow the terms of others that apply while you use Farbeat, such as your mobile plan.</li>
<li>Apple and its companies may enforce these terms against you as a third party.</li>
</ul>'''),
    ('Contact', f'''
<p>Michell Tan Shiqi, Singapore. Questions, complaints or claims: {MAIL}</p>'''),
], '<p>These terms are an agreement between you and me, Michell Tan Shiqi in Singapore. I make and run Farbeat on my own. By using Farbeat, you agree to them. The <a href="/privacy">privacy policy</a> explains how your information is handled.</p>\n')

page('delete-account.html', 'Delete your account · Farbeat', 'How to delete your Farbeat account, with or without the app.', f'''
<h1>Delete your Farbeat account</h1>
<p class="lead">Two ways. Both delete your account and the things you made.</p>
<div class="two">
<section class="card"><h3>Without the app</h3><p>Write from the email address you use for Farbeat. I’ll check that it’s you and delete it within 30 days.</p>
<a class="button" href="mailto:{EMAIL}?subject=Delete%20my%20account">Email me to delete it</a><p class="muted center small">{EMAIL}</p></section>
<section class="card"><h3>In the app, right away</h3><ol><li>Open Settings.</li><li>Tap Delete account.</li><li>Confirm that it’s you.</li></ol></section>
</div>
<div class="note butter"><h3>Paying for Farbeat Pro? Cancel that first.</h3><p>Deleting your account doesn’t stop the subscription. Cancel it in the App Store or Google Play.</p></div>
<div class="two wide">
<section><h2>Deleted for good</h2><p>Your account and profile, letters, voice notes, drawings, photos, little videos, wishes, moods and answers, your city, and the places you added to the map. You’re unpaired at the same time. This can’t be undone.</p></section>
<section><h2>Kept for a while</h2><p>What you did together, such as visits, past dates, songs and games, stays for 30 days so your person can read it. Then it’s deleted, along with the rest of your shared space. Safety reports stay as long as they’re needed to keep people safe (the copy of a reported photo, video or voice note for 180 days at most), and purchase records as long as tax rules require.</p></section>
</div>
<p>To delete one thing and keep your account, open it in the app and choose delete.</p>''')

FAQ = [
    ('How do we pair?', 'One of you makes a code and sends it. The other signs in, chooses “Pair with a code instead” and types it. Codes work for 24 hours.'),
    ('How do I cancel Farbeat Pro?', 'Cancel in the store you bought it from. On iPhone, open the Settings app, tap your name, then Subscriptions. On Android, open Google Play, tap your picture, then Payments and subscriptions. Pro stays on until the period you paid for ends.'),
    ('How do I get a refund?', 'Apple and Google decide on refunds. Ask at <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a> for the App Store, or in Google Play under your order history.'),
    ('I paid, but Pro isn’t showing', 'In Farbeat, open Settings, then Farbeat Pro, and tap “Restore purchases”. Use the same Apple or Google account you paid with. If that doesn’t help, write to me.'),
    ('How do I sign in on a new phone?', 'Install Farbeat, tap “Log in” and use the same email address or Google account as before. Your space comes back with you.'),
    ('Which iPhones does Farbeat work on?', 'Farbeat works on iPhones with iOS 17 or newer.'),
    ('How do I delete my account?', 'In Farbeat, open Settings, then “Delete account”. You can also do it <a href="/delete-account">without the app</a>.'),
]
page('help.html', 'Help · Farbeat', 'Get help with Farbeat or write to its maker.', f'''
<div class="read">
<h1>Help</h1>
<section class="card"><h3>Write to me</h3><p>I make Farbeat on my own, and I read every message.</p>
<a class="button" href="mailto:{EMAIL}">Email Farbeat</a><p class="muted center small">{EMAIL}</p></section>
<section class="note tint"><h3>Is someone hurting or scaring you?</h3><p>In danger right now, call your local emergency number. In the app, you can report or block at any time: open Settings, then “If you don’t feel safe”. You can also write to me.</p></section>
<h2>Common questions</h2>
<div class="faq">
{''.join(f'<details{" open" if i == 0 else ""}><summary>{q}</summary><p>{a}</p></details>' for i, (q, a) in enumerate(FAQ))}
</div>
</div>''')

page('invite.html', 'You’re invited · Farbeat', 'Your person saved you a place in Farbeat.', f'''
<div class="column">
<div class="pair">{mochi(PINK)}{mochi(YELLOW, 'faint')}{HEART.format(' class="heart"')}</div>
<h1 class="center">Your person saved you a&nbsp;place</h1>
<p class="lead center">Farbeat is a tiny private place for just the two of you.</p>
<div class="card center" id="has-code" hidden><p class="muted"><strong>Your code</strong></p><p class="code" id="code"></p>
<a class="button" id="open" href="/">Open in Farbeat</a><button class="button plain" id="copy" type="button">Copy the code</button>
<p class="small" id="said" role="status"></p><p class="muted small">Works for 24 hours from when it was made.</p></div>
<h3>No Farbeat on this phone yet?</h3>
<ol><li>Install Farbeat and sign in.</li><li>Choose “Pair with a code instead”.</li><li>Type the code.</li></ol>
</div>''', '\n<meta name="robots" content="noindex">\n<script src="/invite.js" defer></script>')

page('404.html', 'Page not found · Farbeat', 'This page isn’t here.', f'''
<div class="column center missing">{mochi(PINK)}
<h1>That page isn’t here</h1><p class="lead">The link may be old, or part of it is missing.</p><a class="button" href="/">Go to the start page</a></div>''')

write('_redirects', '/i/* /invite 200\n')
write('_headers', "/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\n")

have = {'/'} | {'/' + os.path.splitext(f)[0] for f in os.listdir(OUT) if f.endswith('.html')} | {'/' + f for f in os.listdir(OUT)} | {'/fonts/' + f for f in os.listdir(os.path.join(OUT, 'fonts'))}
for f in os.listdir(OUT):
    if f.endswith('.html'):
        s = open(os.path.join(OUT, f), encoding='utf-8').read()
        ids = set(re.findall(r'id="([^"]+)"', s))
        for l in re.findall(r'(?:href|src)="([^"]+)"', s):
            assert (l in have) if l.startswith('/') else (l[1:] in ids) if l.startswith('#') else l.startswith(('https://', 'mailto:')), (f, l)
print('built', len([f for f in os.listdir(OUT) if f.endswith('.html')]), 'pages, all links open')
