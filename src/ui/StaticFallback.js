/**
 * Static Fallback
 *
 * What a page shows when the simulation cannot run: WebGL is switched off or
 * blocklisted, startup failed partway, or the GPU reset the context while the
 * page was open. The page is still a page - the header and the links matter
 * more than the fluid behind them - so instead of an error covering everything,
 * the canvas and the controls that only mean something with a running
 * simulation are hidden (style.css, body.no-webgl), a still background stands
 * in for the fluid, and a short note says why.
 */

/** Why the simulation is not running, keyed by reason. */
const MESSAGES = {
    unavailable: 'The live fluid simulation behind this page runs on WebGL, which this browser ' +
        'has switched off. Turning on hardware acceleration, or restarting the browser, ' +
        'usually brings it back.',
    failed: 'The live fluid simulation behind this page could not start in this browser, ' +
        'so this is a still background instead.',
    lost: 'The graphics driver reset and stopped the live simulation. ' +
        'Reload the page to start it again.'
};

/**
 * Map a startup error to the reason shown for it
 *
 * @param {Error} error - What SimulationManager.init() threw
 * @returns {'unavailable'|'failed'} Reason
 */
export function reasonFor(error) {
    return error && error.code === 'webgl-unavailable' ? 'unavailable' : 'failed';
}

/**
 * Swap the simulation for the still background
 *
 * Safe to call more than once: a second call changes nothing.
 *
 * @param {'unavailable'|'failed'|'lost'} reason - Why the simulation is not running
 * @param {Object} [options]
 * @param {boolean} [options.notice=true] - Whether to say so on the page
 */
export function showStaticFallback(reason, { notice = true } = {}) {
    document.body.classList.add('no-webgl');

    if (!notice || document.getElementById('webgl-notice')) return;

    const box = document.createElement('div');
    box.id = 'webgl-notice';
    box.className = 'webgl-notice';
    box.setAttribute('role', 'status');

    const title = document.createElement('p');
    title.className = 'webgl-notice-title';
    title.textContent = 'Simulation unavailable';

    const text = document.createElement('p');
    text.className = 'webgl-notice-text';
    text.textContent = MESSAGES[reason] || MESSAGES.failed;

    const close = document.createElement('button');
    close.className = 'close-btn';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = '×';
    close.addEventListener('click', () => box.remove());

    box.append(title, text, close);

    // Under the header where there is one, so it never sits on the nav, which
    // moves to the bottom of the screen on a phone
    const overlay = document.querySelector('.ui-overlay');
    (overlay || document.body).appendChild(box);
}
