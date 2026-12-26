const key = 'example-notes/first';

export function mountNotes({ label, connect, restore }) {
  const app = document.querySelector('#app');
  app.innerHTML = `<h1>TinyCloud Notes</h1>
    <button id="sign-in" type="button"></button>
    <form hidden><label for="note">Your note</label><textarea id="note" rows="7" required></textarea>
    <button>Save note</button></form><p role="status" aria-live="polite"></p>`;
  const signIn = app.querySelector('#sign-in'), form = app.querySelector('form');
  const note = form.querySelector('textarea'), status = app.querySelector('[role=status]');
  let client;
  async function open(session) {
    if (!session) return;
    const result = await session.kv.get(key);
    if (!result.ok && result.error.code !== 'NOT_FOUND') throw new Error(`Could not open note (${result.error.code})`);
    client = session;
    note.value = result.ok ? result.data.data : '';
    signIn.hidden = true;
    form.hidden = false;
  }
  signIn.textContent = label;
  signIn.onclick = async () => open(await connect());
  if (restore) restore().then(open);
  form.onsubmit = async event => {
    event.preventDefault();
    const result = await client.kv.put(key, note.value);
    if (!result.ok) throw new Error(`Could not save note (${result.error.code})`);
    status.textContent = 'Saved to TinyCloud.';
  };
}
