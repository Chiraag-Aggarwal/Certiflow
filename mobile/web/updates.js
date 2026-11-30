// The native host reads public GitHub Releases and checks the APK before Android installs it.
export function startUpdates() {
  const bridge = window.CertiflowUpdates;
  if (!bridge) return null;
  let state, dismissed = '';
  const banner = document.createElement('aside');
  banner.className = 'update-banner'; banner.hidden = true; banner.setAttribute('aria-live', 'polite');
  document.body.prepend(banner);
  function draw(node, compact) {
    if (!node) return;
    const offered = ['available', 'downloading', 'ready', 'permission'].includes(state?.status);
    if (compact && (!offered || (dismissed === state.newVersion && state.status === 'available'))) { node.hidden = true; return; }
    node.hidden = false; node.replaceChildren();
    const heading = document.createElement(compact ? 'strong' : 'h3');
    heading.textContent = offered ? `Certiflow ${state.newVersion}` : `Android app · ${state.currentVersion}`;
    const message = document.createElement('p'); message.className = 'tiny muted';
    message.textContent = state.message + (state.status === 'downloading' && state.progress >= 0 ? ` ${state.progress}%` : '');
    node.append(heading, message);
    const command = (label, callback, secondary = false) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = `btn small ${secondary ? 'ghost' : ''}`;
      button.textContent = label; button.addEventListener('click', callback); node.append(button);
    };
    if (state.status === 'available') { command('Download update', () => bridge.download()); if (compact) command('Later', () => { dismissed = state.newVersion; draw(banner, true); }, true); }
    else if (state.status === 'ready' || state.status === 'permission') command('Install update', () => bridge.install());
    else if (!compact && !['checking','downloading'].includes(state.status)) command('Check for updates', () => bridge.check(true), true);
  }
  function refresh(next) { state = next; draw(banner, true); draw(document.querySelector('#update-settings'), false); }
  try { refresh(JSON.parse(bridge.state())); }
  catch { banner.remove(); return null; }
  window.addEventListener('certiflow:update', event => { if (event.detail?.status) refresh(event.detail); });
  bridge.check(false);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) bridge.check(false); });
  return { settings() { draw(document.querySelector('#update-settings'), false); } };
}
