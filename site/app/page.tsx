import Ascii from '../components/Ascii'
import CopyPrompt from '../components/CopyPrompt'
import Scramble from '../components/Scramble'

const REPO = 'https://github.com/joefedna/localwaapi'
const NPM = 'https://www.npmjs.com/package/localwaapi'
const HEADLINE = ['Give your agents', 'access to your', 'WhatsApp']

const AGENTS = ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'VS Code', 'Cline', 'Goose', 'OpenCode', 'Zed', 'Claude Desktop']

const STEPS = [
  ['Connect once', 'Paste the prompt. A Chrome window opens and you scan a QR code with your phone, the same way you link WhatsApp Web.'],
  ['Ask your agent', '"What did I miss today?" "Find the address Priya sent." It can read, search and write drafts.'],
  ['You press Send', 'Every message is shown to you in full before it goes out. You choose Send or Don\u2019t send.'],
]

const COMPARE = [
  ['Where it runs', 'Your computer', 'A server you set up', 'Someone else\u2019s servers'],
  ['How it connects', 'The real WhatsApp Web, in Chrome', 'A reverse-engineered client', 'Depends on the provider'],
  ['Who holds your sign-in', 'You', 'You, on that server', 'The provider'],
  ['What gets sent', 'What you approve, or auto-send if you turn it on', 'Whatever the code sends', 'Whatever the API is told'],
  ['Using it from an agent', 'MCP built in', 'You build it', 'You build it'],
  ['Price', 'Free', 'Free, plus hosting', 'Usually a monthly fee'],
]

const PRIVACY = [
  ['No servers of ours', 'It runs entirely on your machine and talks only to WhatsApp, the same way your browser does.'],
  ['No account, no tracking', 'There is nothing to sign up for, and the software does not collect analytics.'],
  ['Your sign-in stays yours', 'The QR code appears only in the Chrome window. Your agent never sees it.'],
  ['Nothing else can reach it', 'The service listens only on your own computer and needs a token. Websites and other devices cannot connect.'],
]

const FAQ = [
  ['Is this an official WhatsApp product?', 'No. It is an independent open source project, not affiliated with WhatsApp or Meta.'],
  [
    'Can my number get banned?',
    'It can. WhatsApp\u2019s terms do not allow automation, and any unofficial tool carries that risk. Do not use it for bulk messages or to contact people who do not know you.',
  ],
  [
    'Which agents does it work with?',
    'Any app that can run a local MCP server, including Claude, Codex, Gemini CLI, Cursor, VS Code, Cline, Goose, OpenCode and Zed. Assistants that run only on the web or on a phone cannot use it.',
  ],
  [
    'Does my computer need to stay on?',
    'Yes. It works while your computer is awake and online, and the WhatsApp window is open. The window stays minimized.',
  ],
  [
    'Can an agent send without asking me?',
    'Not by default. If you prefer, you can turn on automatic sending for text messages, for every chat or only the ones you pick. Files always need approval. One caveat: an agent that can run any command on your computer could get around approval, so run those in a sandbox.',
  ],
  ['How do I remove it?', 'Remove the linked device in WhatsApp on your phone, then delete the .localwaapi folder in your home folder.'],
]

export default function Page() {
  return (
    <>
      <header className="nav">
        <div className="wrap nav-row">
          <a href="#top" className="brand">
            <span className="brand-dot" aria-hidden="true" />
            localwaapi
          </a>
          <nav className="nav-links" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#compare">Compare</a>
            <a href="#privacy">Privacy</a>
            <a href="#faq">FAQ</a>
          </nav>
          <a href={REPO} className="nav-button">
            GitHub
          </a>
        </div>
      </header>

      <main id="top">
        <section className="hero wrap">
          <div className="hero-copy">
            <a href={NPM} className="pill">
              <span className="pill-dot" aria-hidden="true" />
              v0.1.0 is on npm
            </a>
            <h1 aria-label={HEADLINE.join(' ')}>
              <Scramble lines={HEADLINE} />
            </h1>
            <p className="lede">
              Let Claude, Codex, Cursor and other agents read your WhatsApp and draft replies from your own number. It runs on
              your computer, and nothing is sent until you approve it.
            </p>
            <p className="prompt-label">Paste this into your agent to set it up</p>
            <CopyPrompt />
            <p className="note">
              Free and open source. Needs Node.js 20 or later and Google Chrome. <a href="/install.md">See what your agent will do</a>
            </p>
          </div>
          <div className="hero-art">
            <Ascii variant="globe" size={11} className="globe" />
          </div>
        </section>

        <section className="works" aria-label="Works with">
          <div className="wrap works-row">
            <p className="works-label">Works with</p>
            <div className="marquee">
              <ul className="marquee-track">
                {[...AGENTS, ...AGENTS].map((name, i) => (
                  <li key={i} aria-hidden={i >= AGENTS.length}>
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="how" className="section wrap">
          <h2>Your agent drafts. You decide.</h2>
          <p className="sub">localwaapi connects your agent to the WhatsApp account you already use. Setup takes about a minute.</p>

          <div className="flow" aria-hidden="true">
            <span className="node">your agent</span>
            <span className="track track-a">
              <i />
            </span>
            <span className="node gate">
              <b className="gate-ask">send? [y/n]</b>
              <b className="gate-yes">approved</b>
            </span>
            <span className="track track-b">
              <i />
            </span>
            <span className="node arrive">WhatsApp</span>
          </div>

          <ol className="steps">
            {STEPS.map(([title, body], i) => (
              <li key={title}>
                <span className="step-n">{i + 1}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="compare" className="section wrap">
          <h2>Why not Baileys or a hosted API?</h2>
          <p className="sub">Those are built for servers and bulk messaging. This is built for one person and their agent.</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Comparison">
            <table>
              <thead>
                <tr>
                  <td />
                  <th scope="col" className="us">
                    localwaapi
                  </th>
                  <th scope="col">Baileys tools</th>
                  <th scope="col">Hosted APIs</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map(([label, us, baileys, hosted]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td className="us">{us}</td>
                    <td>{baileys}</td>
                    <td>{hosted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="aside">
            It also works with the personal number you already have. The official Business API needs a business account and
            approved templates.
          </p>
        </section>

        <section id="privacy" className="wrap">
          <div className="panel">
            <Ascii variant="field" color="#ffffff" size={13} className="panel-art" />
            <div className="panel-body">
              <h2>Your chats stay on your computer.</h2>
              <p className="panel-sub">There is no localwaapi cloud. We could not read your messages if we wanted to.</p>
              <dl className="points">
                {PRIVACY.map(([title, body]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd>{body}</dd>
                  </div>
                ))}
              </dl>
              <p className="panel-note">
                One thing to know: whatever your agent reads is sent to the AI provider behind that agent, as with anything else
                you show it.
              </p>
            </div>
          </div>
        </section>

        <section id="faq" className="section wrap faq">
          <h2>Questions</h2>
          <div className="faq-list">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span className="plus" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="cta wrap">
          <h2>Set it up in one message</h2>
          <CopyPrompt />
        </section>
      </main>

      <footer className="footer">
        <div className="wrap">
          <Ascii variant="word" className="wordmark" />
          <div className="footer-row">
            <p>Not affiliated with WhatsApp or Meta. MIT licensed.</p>
            <nav aria-label="Project links">
              <a href={REPO}>GitHub</a>
              <a href={NPM}>npm</a>
              <a href={`${REPO}/blob/main/SECURITY.md`}>Security</a>
            </nav>
          </div>
        </div>
      </footer>
    </>
  )
}
