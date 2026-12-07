/**
 * Main Application Entry Point
 * 
 * Initializes the fluid simulation and starts the render loop.
 * 
 * References:
 * - architecture.md - Main Entry Point
 */

import { SimulationManager } from './core/SimulationManager.js';
import { LoadingScreen } from './ui/LoadingScreen.js';
import { showStaticFallback, reasonFor } from './ui/StaticFallback.js';
import { AsciiRenderer } from './rendering/AsciiRenderer.js';
import { ASCII_SCHEMES } from './rendering/asciiSchemes.js';
import { Config } from './config.js';
import { groupedScenes, findScene, isAvailable, DEFAULT_SCENE } from './scenes/index.js';

// Global state
let simulation = null;

/**
 * The pages the edge arrows flip between, each with the way it is shown: the
 * colour field as it always looked, and the night lake as ASCII. A page's
 * look also applies when the site opens on it.
 */
const PAGES = [
    { scene: 'colour-field', ascii: false },
    { scene: 'mb-night-lake', ascii: true }
];
let ascii = null;
let lastTime = 0;
let frameCount = 0;
let fpsDisplay = null;
let frametimeDisplay = null;
let resizePending = false;

// Set when startup fails or the GPU takes the context away: from then on the
// page shows the static fallback and nothing drives the simulation
let stopped = false;

/**
 * Initialize the application
 */
async function init() {
    const canvas = document.getElementById('fluid-canvas');
    const loading = new LoadingScreen(document.getElementById('loading'));

    try {
        // Resize canvas to fill window
        resizeCanvas(canvas);

        // Create config
        const config = new Config();

        // Create simulation
        simulation = new SimulationManager(canvas, config);

        // Initialize (loads shaders, creates FBOs, etc.), reporting progress
        // to whichever loading concept was picked for this visit
        await simulation.init((progress) => loading.setProgress(progress));

        // Expose for debugging once there is something to expose
        window.simulation = simulation;

        // Off until the settings panel turns it on, or a link does
        ascii = new AsciiRenderer(simulation);
        await ascii.init();
        window.ascii = ascii;

        // A link can open the page in a given state, so a scene can be shared
        // as it was seen: ?scene=campfire&ascii=inferno&cell=3. Read before the
        // settings panel is built, so the panel shows what the link asked for.
        const params = new URLSearchParams(location.search);
        const linked = params.get('scene') && findScene(params.get('scene'));
        const opening = linked && isAvailable(linked) ? linked : findScene(DEFAULT_SCENE);

        // Whether to open in ASCII: what the link says if it says, else how
        // the opening page is meant to be seen, else the config's default.
        // ?ascii=off shows the fluid as it is.
        const asciiParam = params.get('ascii');
        const page = PAGES.find((p) => p.scene === opening.id);
        const wantAscii = params.has('ascii') ? asciiParam !== 'off' : (page ? page.ascii : config.ASCII_DEFAULT);
        if (wantAscii) {
            ascii.setScheme(asciiParam || config.ASCII_SCHEME);
            const cell = parseFloat(params.get('cell'));
            if (cell > 0) ascii.setCellSize(cell);
            ascii.start();
        }

        // Load the opening scene before the first frame is drawn
        await simulation.loadScene(opening);

        // Setup UI
        setupUI();

        // Coalesce resize events into one rebuild per frame: dragging a window
        // edge fires them faster than the framebuffers can be reallocated.
        window.addEventListener('resize', () => {
            if (resizePending || stopped) return;
            resizePending = true;
            requestAnimationFrame(() => {
                resizePending = false;
                if (stopped) return;
                resizeCanvas(canvas);
                simulation.resize();
                ascii.refresh();
            });
        });

        // A GPU reset or a driver crash takes the context away for good: the
        // simulation does not rebuild itself, so stop drawing into a dead
        // canvas and show the still background, as if it had never started.
        canvas.addEventListener('webglcontextlost', () => {
            console.warn('WebGL context lost; showing the static background');
            stopped = true;
            showStaticFallback('lost', { notice: !loading.quiet });
        });

        // Start render loop before the handoff so the sim is already running
        // by the time the loading screen fades away
        lastTime = performance.now();
        requestAnimationFrame(render);

        await loading.finish();

        console.log('Fluid simulation initialized successfully!');

    } catch (error) {
        // No WebGL, or startup failed partway. The page is still worth having:
        // drop the overlay rather than covering the header and the links with
        // an error, and put a still background where the fluid would be.
        console.error('Failed to initialize simulation:', error);
        stopped = true;
        loading.dismiss();
        showStaticFallback(reasonFor(error), { notice: !loading.quiet });
    }
}

/**
 * Render loop
 * 
 * @param {number} currentTime - Current time in milliseconds
 */
function render(currentTime) {
    if (stopped) return;

    // Elapsed is what actually happened; dt is what the solver is willing to
    // take in one step. Reporting the first and integrating the second is why
    // the stats panel used to insist the page was running at 62fps.
    const elapsed = (currentTime - lastTime) / 1000;
    const dt = Math.min(elapsed, 0.016);
    lastTime = currentTime;

    // Update simulation
    simulation.update(dt);

    // Render to screen, as text in ASCII mode
    if (ascii.active) ascii.render();
    else simulation.render();

    // Update performance stats
    frameCount++;
    updateStats(elapsed);

    // Continue loop
    requestAnimationFrame(render);
}

/**
 * Update performance statistics
 *
 * @param {number} elapsed - Real time since the previous frame, in seconds
 */
function updateStats(elapsed) {
    if (fpsDisplay && frametimeDisplay && elapsed > 0) {
        fpsDisplay.textContent = Math.round(1 / elapsed);
        frametimeDisplay.textContent = Math.round(elapsed * 1000) + 'ms';
    }
}

/**
 * Resize canvas to fill window
 *
 * The drawing buffer is sized in device pixels here and nowhere else, so the
 * simulation can treat canvas.width/height as authoritative.
 *
 * @param {HTMLCanvasElement} canvas - Canvas element
 */
function resizeCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    canvas.style.width = '100%';
    canvas.style.height = '100%';
}

/**
 * Setup UI interactions
 */
function setupUI() {
    // Info panel toggle
    const infoBtn = document.getElementById('info-btn');
    const infoPanel = document.getElementById('info-panel');
    const closeInfo = document.getElementById('close-info');

    if (infoBtn && infoPanel) {
        infoBtn.addEventListener('click', () => {
            infoPanel.classList.toggle('hidden');
            if (settingsPanel) settingsPanel.classList.add('hidden'); // Close settings panel
        });
    }

    if (closeInfo && infoPanel) {
        closeInfo.addEventListener('click', () => {
            infoPanel.classList.add('hidden');
        });
    }

    // Settings panel toggle
    const settingsBtn = document.getElementById('settings-btn');
    const settingsPanel = document.getElementById('settings-panel');
    const closeSettings = document.getElementById('close-settings');

    if (settingsBtn && settingsPanel) {
        settingsBtn.addEventListener('click', () => {
            settingsPanel.classList.toggle('hidden');
            if (infoPanel) infoPanel.classList.add('hidden'); // Close info panel
        });
    }

    if (closeSettings && settingsPanel) {
        closeSettings.addEventListener('click', () => {
            settingsPanel.classList.add('hidden');
        });
    }

    // Setup settings controls
    setupSettingsControls();

    // Stats display
    fpsDisplay = document.getElementById('fps-value');
    frametimeDisplay = document.getElementById('frametime-value');

    // Toggle stats with 'S' key
    document.addEventListener('keydown', (e) => {
        if (e.key === 's' || e.key === 'S') {
            const stats = document.getElementById('stats');
            if (stats) {
                stats.classList.toggle('hidden');
            }
        }

        // Toggle pause with spacebar
        // if (e.key === ' ') {
        //     e.preventDefault();
        //     if (simulation && simulation.config) {
        //         simulation.config.PAUSED = !simulation.config.PAUSED;
        //     }
        // }
    });
}

// Start application when DOM is loaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

function setupSettingsControls() {
    if (!simulation || !simulation.config) return;
    const config = simulation.config;
    const bloom = document.getElementById('bloom-toggle');
    const sunrays = document.getElementById('sunrays-toggle');
    const shading = document.getElementById('shading-toggle');
    const obstacles = document.getElementById('obstacles-toggle');
    if (bloom) { bloom.checked = config.BLOOM; bloom.addEventListener('change', (e) => config.BLOOM = e.target.checked); }
    if (sunrays) { sunrays.checked = config.SUNRAYS; sunrays.addEventListener('change', (e) => config.SUNRAYS = e.target.checked); }
    if (shading) { shading.checked = config.SHADING; shading.addEventListener('change', (e) => config.SHADING = e.target.checked); }
    if (obstacles) { obstacles.checked = config.SHOW_OBSTACLES; obstacles.addEventListener('change', (e) => config.SHOW_OBSTACLES = e.target.checked); }

    // Lake: the extras a scene with water can have. Each is the scene's to set
    // and the visitor's to switch off; a scene switch puts them back.
    for (const [id, key] of [['landscape-toggle', 'LANDSCAPE'], ['waves-toggle', 'WAVES'], ['sparks-toggle', 'FALLING_SPARKS'], ['trees-burn-toggle', 'TREES_BURN']]) {
        const el = document.getElementById(id);
        if (el) { el.checked = config[key]; el.addEventListener('change', (e) => config[key] = e.target.checked); }
    }
    const firelight = document.getElementById('firelight-toggle');
    if (firelight) {
        firelight.checked = config.FIRELIGHT > 0;
        firelight.addEventListener('change', (e) => {
            const scene = simulation.activeScene && simulation.activeScene.config;
            config.FIRELIGHT = e.target.checked ? ((scene && scene.FIRELIGHT) || 0.7) : 0;
        });
    }

    const asciiToggle = document.getElementById('ascii-toggle');
    if (asciiToggle) {
        asciiToggle.checked = ascii.active;
        asciiToggle.addEventListener('change', (e) => e.target.checked ? ascii.start() : ascii.stop());
    }
    setupSlider('ascii-cell-size', 'ascii-cell-value', ascii.cellSize, (v) => ascii.setCellSize(parseFloat(v)));

    const asciiScheme = document.getElementById('ascii-scheme');
    if (asciiScheme) {
        for (const scheme of ASCII_SCHEMES) {
            let group = [...asciiScheme.children].find((g) => g.label === scheme.group);
            if (!group) {
                group = document.createElement('optgroup');
                group.label = scheme.group;
                asciiScheme.appendChild(group);
            }
            const option = document.createElement('option');
            option.value = scheme.id;
            option.textContent = scheme.label;
            group.appendChild(option);
        }
        asciiScheme.value = ascii.scheme.id;
        asciiScheme.addEventListener('change', (e) => ascii.setScheme(e.target.value));
    }

    // Interaction options
    const splatOnMove = document.getElementById('splat-on-move-toggle');
    const continuousColor = document.getElementById('continuous-color-toggle');
    const windTunnel = document.getElementById('wind-tunnel-toggle');
    const outflowBoundary = document.getElementById('outflow-boundary-toggle');
    if (splatOnMove) { splatOnMove.checked = config.SPLAT_ON_MOVE; splatOnMove.addEventListener('change', (e) => config.SPLAT_ON_MOVE = e.target.checked); }
    if (continuousColor) { continuousColor.checked = config.CONTINUOUS_COLOR_CHANGE; continuousColor.addEventListener('change', (e) => config.CONTINUOUS_COLOR_CHANGE = e.target.checked); }
    if (windTunnel) { windTunnel.checked = config.WIND_TUNNEL_MODE; windTunnel.addEventListener('change', (e) => config.WIND_TUNNEL_MODE = e.target.checked); }
    if (outflowBoundary) {
        outflowBoundary.checked = config.OUTFLOW_BOUNDARY;
        outflowBoundary.addEventListener('change', (e) => {
            config.OUTFLOW_BOUNDARY = e.target.checked;
            simulation.updateOutflowShaders(); // Recompile shaders with new keyword
        });
    }

    setupSlider('wind-tunnel-force', 'wind-force-value', config.WIND_TUNNEL_FORCE, (v) => config.WIND_TUNNEL_FORCE = parseInt(v));
    setupSlider('color-change-speed', 'color-speed-value', config.COLOR_CHANGE_SPEED, (v) => config.COLOR_CHANGE_SPEED = parseInt(v), 'ms');
    setupSlider('velocity-dissipation', 'vel-diss-value', config.VELOCITY_DISSIPATION, (v) => config.VELOCITY_DISSIPATION = parseFloat(v));
    setupSlider('density-dissipation', 'den-diss-value', config.DENSITY_DISSIPATION, (v) => config.DENSITY_DISSIPATION = parseFloat(v));
    setupSlider('curl-strength', 'curl-value', config.CURL, (v) => config.CURL = parseInt(v));
    setupSlider('pressure-iterations', 'pressure-value', config.PRESSURE_ITERATIONS, (v) => config.PRESSURE_ITERATIONS = parseInt(v));
    setupSlider('wall-slip', 'wall-slip-value', config.WALL_SLIP, (v) => config.WALL_SLIP = parseFloat(v));
    setupSlider('splat-force', 'force-value', config.SPLAT_FORCE, (v) => config.SPLAT_FORCE = parseInt(v));
    setupSlider('splat-radius', 'radius-value', config.SPLAT_RADIUS, (v) => config.SPLAT_RADIUS = parseFloat(v));

    setupSceneMenu();
    setupPageArrows();

    const reset = document.getElementById('reset-settings');
    if (reset) reset.addEventListener('click', () => location.reload());
}

/**
 * Build the scene menu from the registry
 *
 * Scenes whose simulation feature has not been built yet are listed but
 * disabled, so the menu never offers something that would quietly do nothing.
 */
function setupSceneMenu() {
    const selector = document.getElementById('scene-preset');
    if (!selector) return;

    selector.textContent = '';

    for (const { group, scenes } of groupedScenes()) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group;

        for (const scene of scenes) {
            const option = document.createElement('option');
            option.value = scene.id;
            option.textContent = isAvailable(scene) ? scene.label : `${scene.label} (soon)`;
            option.disabled = !isAvailable(scene);
            option.title = scene.description || '';
            optgroup.appendChild(option);
        }

        selector.appendChild(optgroup);
    }

    selector.value = simulation.activeScene ? simulation.activeScene.id : DEFAULT_SCENE;

    selector.addEventListener('change', async (e) => {
        const scene = findScene(e.target.value);
        if (!scene) return;
        await simulation.loadScene(scene);
        // A palette scene changes the colour the text is drawn on
        ascii.refresh();
        syncSettingsControls();
    });
}

/**
 * Wire the arrows at the screen's edges, and the arrow keys, to flip pages
 */
function setupPageArrows() {
    const go = (step) => {
        if (stopped) return;
        const current = PAGES.findIndex((page) => page.scene === simulation.activeScene?.id);
        // From a scene that is not one of the pages, either arrow goes to the first
        const next = current < 0 ? 0 : (current + step + PAGES.length) % PAGES.length;
        showPage(PAGES[next]);
    };

    document.getElementById('page-prev')?.addEventListener('click', () => go(-1));
    document.getElementById('page-next')?.addEventListener('click', () => go(1));

    document.addEventListener('keydown', (e) => {
        // Not while typing or using a control: the arrow keys work those
        if (e.target.closest('input, select, textarea')) return;
        if (e.key === 'ArrowLeft') go(-1);
        if (e.key === 'ArrowRight') go(1);
    });
}

/**
 * Show one of the pages: its scene, and ASCII on or off as it is meant to be
 *
 * @param {{scene: string, ascii: boolean}} page - From PAGES
 */
async function showPage(page) {
    const scene = findScene(page.scene);
    if (!scene || !isAvailable(scene)) return;

    await simulation.loadScene(scene);
    if (page.ascii) ascii.start(); else ascii.stop();
    ascii.refresh();

    const selector = document.getElementById('scene-preset');
    if (selector) selector.value = scene.id;
    const toggle = document.getElementById('ascii-toggle');
    if (toggle) toggle.checked = ascii.active;
    syncSettingsControls();
}

/**
 * Push the current config back into the settings panel
 *
 * A scene rewrites most of what the sliders control, so the panel has to be
 * re-read from the config rather than left showing the previous scene's values.
 */
function syncSettingsControls() {
    if (!simulation || !simulation.config) return;
    const config = simulation.config;

    const checkboxes = {
        'bloom-toggle': 'BLOOM',
        'sunrays-toggle': 'SUNRAYS',
        'shading-toggle': 'SHADING',
        'obstacles-toggle': 'SHOW_OBSTACLES',
        'splat-on-move-toggle': 'SPLAT_ON_MOVE',
        'continuous-color-toggle': 'CONTINUOUS_COLOR_CHANGE',
        'wind-tunnel-toggle': 'WIND_TUNNEL_MODE',
        'outflow-boundary-toggle': 'OUTFLOW_BOUNDARY',
        'landscape-toggle': 'LANDSCAPE',
        'waves-toggle': 'WAVES',
        'sparks-toggle': 'FALLING_SPARKS',
        'trees-burn-toggle': 'TREES_BURN'
    };
    for (const [id, key] of Object.entries(checkboxes)) {
        const el = document.getElementById(id);
        if (el) el.checked = config[key];
    }

    // Firelight is a strength, not a switch: on means the scene's own amount
    const firelight = document.getElementById('firelight-toggle');
    if (firelight) firelight.checked = config.FIRELIGHT > 0;

    const sliders = {
        'wind-tunnel-force': ['wind-force-value', 'WIND_TUNNEL_FORCE', 'ms'],
        'color-change-speed': ['color-speed-value', 'COLOR_CHANGE_SPEED', 'ms'],
        'velocity-dissipation': ['vel-diss-value', 'VELOCITY_DISSIPATION', ''],
        'density-dissipation': ['den-diss-value', 'DENSITY_DISSIPATION', ''],
        'curl-strength': ['curl-value', 'CURL', ''],
        'pressure-iterations': ['pressure-value', 'PRESSURE_ITERATIONS', ''],
        'wall-slip': ['wall-slip-value', 'WALL_SLIP', ''],
        'splat-force': ['force-value', 'SPLAT_FORCE', ''],
        'splat-radius': ['radius-value', 'SPLAT_RADIUS', '']
    };
    for (const [id, [valueId, key, suffix]] of Object.entries(sliders)) {
        const slider = document.getElementById(id);
        const display = document.getElementById(valueId);
        if (!slider || !display) continue;
        slider.value = config[key];
        display.textContent = slider.value + (id === 'color-change-speed' ? suffix : '');
    }
}

/**
 * Wire a range input to a config value
 *
 * The slider is seeded from the config rather than from its markup, so the
 * panel cannot open showing a number the simulation is not actually using.
 *
 * @param {string} id - Range input element id
 * @param {string} valId - Element that displays the current value
 * @param {number} initial - Current config value
 * @param {function(string): void} callback - Applies a new value
 * @param {string} [suffix] - Unit appended to the displayed value
 */
function setupSlider(id, valId, initial, callback, suffix = '') {
    const slider = document.getElementById(id);
    const display = document.getElementById(valId);
    if (!slider || !display) return;

    slider.value = initial;
    display.textContent = slider.value + suffix;

    slider.addEventListener('input', (e) => {
        display.textContent = e.target.value + suffix;
        callback(e.target.value);
    });
}
