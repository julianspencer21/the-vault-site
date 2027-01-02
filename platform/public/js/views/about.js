// First-visit notice, feedback, terms and privacy.
import { $, html, modal, on, set, state, toast } from '../core.js';

const page = (title, body) => async (root) => { set(root, html`<div class="head"><div><h1>${title}</h1></div></div><div class="card pad prose">${body}</div>`); };

export const terms = page('Terms', html`<p>These cover VaultScope. "We" means the person running it and anyone helping them. By using it, you agree to these terms.</p>
<h2>This is not advice</h2><p>VaultScope is a screening tool. A grade shows how closely a stock matches preset rules. It is not a recommendation to buy, sell or hold anything, and it does not take your situation into account. Trade plans, position sizes, backtests and AI answers are examples and research, not instructions. Using VaultScope does not make you our client. The people who run it may own or trade the stocks graded here.</p>
<h2>The grades are unproven</h2><p>We tested the rules on past prices, and higher grades did not reliably do better than lower ones. We do not claim that following them would make money. Investing involves risk, including losing the money you put in. Short selling can lose more than you put in.</p>
<h2>The data</h2><p>Prices, financial figures and headlines come from outside sources, are processed by computer, and can be wrong, delayed or missing. Check your broker and the company's own filings before you rely on a number. VaultScope is not connected to any company it grades.</p>
<h2>Vault AI</h2><p>Answers are written by an AI model and can be wrong. Check anything that matters.</p>
<h2>As it is</h2><p>The service comes without promises that it is accurate, always available or free of errors, and it may change or end. As far as the law allows, we are not responsible for losses that come from using it. Download a backup of your data from Settings if it matters to you.</p>
<h2>What we ask of you</h2><ul><li>Do not copy, resell or republish the service, or collect its data by computer.</li><li>If you share a card, do not present a grade as advice or as a prediction.</li><li>Keep your password to yourself.</li></ul>
<h2>Questions</h2><p>Ask in The Vault Discord.</p>`);

export const privacy = page('Privacy', html`<p>There are no ads and no visitor tracking.</p>
<h2>Without an account</h2><p>Your journal, portfolio, watchlists and settings are saved in your own browser. We cannot see them. Clear this site's data in your browser to remove them.</p>
<h2>With an account</h2><p>We store your email, name, a scrambled form of your password if you chose one, and what you save: journal, portfolio, watchlists, alerts, drawings and settings. Signing in with Google also gives us your profile picture. Broker keys are stored encrypted and used only to read your positions and trades. One cookie keeps you signed in. Delete your account in Settings and all of this is erased.</p>
<h2>What other companies see</h2><ul><li><b>The web host</b> receives your IP address and basic browser details, as any website host does.</li><li><b>Google</b> is contacted when you open the sign-in window, if Google sign-in is turned on.</li><li><b>X</b> receives your IP address and browser details when you open the News and X page, and may use cookies.</li><li><b>Anthropic</b> receives your question and the stock, portfolio or journal data it needs when you use Vault AI or let it write your daily brief.</li><li><b>Alpaca</b> and <b>Discord</b> are contacted only if you connect them.</li></ul>
<h2>Feedback</h2><p>The feedback button only copies text. Nothing is sent until you paste it into Discord.</p><h2>Questions</h2><p>Ask in The Vault Discord.</p>`);

export function notice() {
  try { if (localStorage.getItem('vault:notice') === '1') return; } catch { return; }
  modal('Before you start', html`<div class="pad stack"><div class="prose"><ul><li><b>It is a screening tool, not advice.</b> A grade shows how well a stock fits a set of rules.</li><li><b>The grades are unproven.</b> In our own test on past prices, higher grades did not reliably do better than lower ones.</li><li><b>Data can be late or wrong.</b> Confirm with your broker before trading. The people running VaultScope may own stocks graded here.</li></ul></div><div class="acts" style="justify-content:space-between"><span class="mut sml"><a class="link" href="#/terms">Terms</a> and <a class="link" href="#/privacy">privacy</a></span><button class="btn pri" data-ok autofocus>I understand and agree</button></div></div>`, (el, close) => on(el, 'click', '[data-ok]', () => { try { localStorage.setItem('vault:notice', '1'); } catch { /* storage blocked */ } close(); }));
}

export function feedback() {
  modal('Send feedback', html`<form class="pad form"><p class="mut full">This copies your message so you can paste it into Discord. It adds the page you are on and your screen size.</p><label class="f full">What kind?<select name="kind">${['Something confused me', 'Something is broken', 'I have an idea', 'I liked something'].map((x) => html`<option>${x}</option>`)}</select></label><label class="f full">Your feedback<textarea name="text" required maxlength="1500" placeholder="What did you expect, and what happened?"></textarea></label><div class="acts full" style="justify-content:flex-end"><a class="btn" href="${state.cfg.discord}" target="_blank" rel="noopener">Open Discord</a><button class="btn pri">Copy for Discord</button></div></form>`, (el) => {
    const f = $('form', el), page = decodeURIComponent(location.hash || '#/').slice(0, 60);
    f.addEventListener('submit', async (e) => { e.preventDefault(); const t = `**VaultScope: ${f.kind.value}**\n${f.text.value.trim()}\n-# Page ${page}, screen ${innerWidth}x${innerHeight}`; try { await navigator.clipboard.writeText(t); toast('Copied. Paste it into Discord.'); } catch { f.text.removeAttribute('maxlength'); f.text.value = t; f.text.select(); toast('Copying was blocked. The text is selected, so copy it yourself.', true); } });
  });
}
