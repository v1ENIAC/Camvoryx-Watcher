'use strict';

const state = {
    isAuthenticated: false, authMode: 'login', activeView: 'lobby', isFullscreen: false,
    streamState: 'idle', permissions: [
        { id: 'mic', name: 'Mikrofon', desc: 'Vision hoparlörüne konuşmak için' },
        { id: 'notif', name: 'Bildirimler', desc: 'Cihazın bildirim izni' },
        { id: 'network', name: 'Ağ durumu', desc: 'Bağlantı takibi' },
        { id: 'install', name: 'APK kurulumu', desc: 'GitHub güncellemelerini kurmak için' }
    ]
};
const $ = id => document.getElementById(id);
const native = (action, data = {}) => window.Android?.command(action, JSON.stringify(data));
const send = data => native('signal', data);
const video = $('remoteVideo');
const stage = $('videoStageContainer');
const frame = $('rotatableVideoCanvas');
const originalFullscreen = setFullscreenMode;
const originalSection = switchMainSection;
const originalTheme = toggleTheme;
const presets = ['wall-0.jpg', 'wall-1.jpg', 'wall-2.jpg', 'user-wallpaper.jpg', ''];
const devices = new Map();
let selected, call, watchTimer, retryTimer, serverReady = false, battery = null;
let hasPlayed = false, recovering = false, retryCount = 0;
let requestedQuality = 'sd', receivedQuality = '', rotation = 0;
let controls = {}, micPending = false, enhancement;

function handleAuthSubmit(event) {
    event.preventDefault();
    const password = $('authPassword').value;
    if (password.length < 8) { showToast('Şifre en az 8 karakter olmalı.'); return; }
    native('auth', {
        username: $('authUsername').value.trim(), password,
        name: $('registerDeviceName')?.value.trim() ?? '',
        register: state.authMode === 'register'
    });
    $('authPassword').value = '';
}
function handleLogout() { exitStreamToLobby(); native('logout'); }
function refreshLobby() {
    native('refresh');
    $('lobbyRefreshIcon').classList.add('animate-spin');
    setTimeout(() => $('lobbyRefreshIcon').classList.remove('animate-spin'), 1500);
}
function openPermissionPrompt(index) { native('permission', { id: state.permissions[index].id }); }
function openLogShareSheet() { native('shareLogs'); }
function handleWallpaperUpload() {}

function batteryText(value) {
    if (!value || !Number.isInteger(value.percent) || value.percent < 0 || value.percent > 100) return 'Pil —';
    return 'Pil %' + value.percent + (value.charging ? ' · Şarjda' : '');
}

function renderLobby() {
    const list = $('broadcasterLobbyList');
    const nodes = [...devices.values()].map(device => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'glass-panel w-full rounded-[26px] p-4 border border-slate-200/80 dark:border-slate-800/80 text-left flex items-center justify-between gap-3';
        row.disabled = !device.ready || !serverReady;
        row.addEventListener('click', () => openBroadcasterStream(device.id));
        const lines = document.createElement('span');
        const title = document.createElement('strong');
        title.className = 'block text-sm font-extrabold break-all';
        title.textContent = device.name;
        const detail = document.createElement('span');
        detail.className = 'block text-xs mt-1 text-slate-500 dark:text-slate-400';
        detail.textContent = batteryText(device.battery);
        lines.append(title, detail);
        const presence = document.createElement('span');
        presence.className = 'rounded-full px-3 py-1 text-xs font-bold ' +
            (row.disabled ? 'bg-slate-200/70 dark:bg-slate-700' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400');
        presence.textContent = row.disabled ? 'Çevrimdışı' : 'Hazır';
        row.append(lines, presence);
        return row;
    });
    list.replaceChildren(...nodes);
    $('emptyLobbyCard').classList.toggle('hidden', nodes.length !== 0);
}

function status(value) {
    setStreamConnectionState(value);
    paintControls();
}

function openBroadcasterStream(id) {
    const device = devices.get(id);
    if (!device?.ready || !serverReady) { showToast('Bu Vision şu anda hazır değil.'); return; }
    closeCall(true);
    selected = device;
    hasPlayed = false;
    recovering = false;
    retryCount = 0;
    rotation = 0;
    requestedQuality = localStorage.getItem('quality') === 'hd' ? 'hd' : 'sd';
    battery = device.battery;
    $('streamBroadcasterTitle').textContent = device.name;
    originalSection('stream');
    fit();
    beginWatch();
}

function beginWatch() {
    if (!selected || !serverReady || state.activeView !== 'stream') return;
    status(recovering ? 'reconnecting' : 'connecting');
    closeCall(true);
    send({ type: 'watch', deviceId: selected.id, quality: requestedQuality });
    native('log', { event: 'watch' });
    watchTimer = setTimeout(() => {
        if (!call || call.pc.connectionState !== 'connected') fail();
    }, 38_000);
}

function fail() {
    if (hasPlayed || recovering) { recoverStream(true); return; }
    closeCall(true);
    if (selected) status('failed');
    native('log', { event: 'direct-failed' });
}

function retryStreamConnection() {
    if (!selected) return;
    retryCount = 0;
    if (!serverReady) {
        if (automaticRecovery) recoverStream(false);
        native('refresh');
    } else if (!devices.get(selected.id)?.ready) recoverStream(true);
    else beginWatch();
}

function recoverStream(notify, logEvent = 'direct-failed') {
    if (!selected || state.activeView !== 'stream') return;
    if (!recovering) native('log', { event: logEvent });
    if (!automaticRecovery) {
        closeCall(notify);
        recovering = false;
        status('failed');
        return;
    }
    recovering = true;
    closeCall(notify);
    status('reconnecting');
    scheduleWatch();
}

function scheduleWatch() {
    if (!automaticRecovery || !recovering || !selected || !serverReady || call || watchTimer || retryTimer ||
            state.activeView !== 'stream' || !devices.get(selected.id)?.ready) return;
    const wait = Math.min(15000, 1000 * (2 ** Math.min(4, retryCount++)));
    retryTimer = setTimeout(() => {
        retryTimer = null;
        if (recovering && selected && devices.get(selected.id)?.ready) beginWatch();
    }, wait);
}

function closeCall(notify) {
    clearTimeout(watchTimer);
    clearTimeout(retryTimer);
    watchTimer = null;
    retryTimer = null;
    enhancement?.stop();
    const previous = call;
    call = null;
    if (previous) {
        clearTimeout(previous.timingTimer);
        if (notify) send({ type: 'end', id: previous.id });
        clearTimeout(previous.disconnect);
        previous.mic?.stop();
        previous.pc.close();
    }
    controls = {};
    receivedQuality = '';
    video.srcObject = null;
    video.muted = true;
}

function exitStreamToLobby() {
    closeCall(true);
    selected = null;
    hasPlayed = false;
    recovering = false;
    retryCount = 0;
    rotation = 0;
    if (state.activeView === 'stream') originalSection('lobby');
    if (state.isFullscreen) setFullscreenMode(false);
    native('log', { event: 'end' });
}

switchMainSection = target => {
    if (state.activeView === 'stream' && target !== 'stream') exitStreamToLobby();
    originalSection(target);
};

async function connectSession(event) {
    if (!selected || state.activeView !== 'stream' || call || !watchTimer) {
        send({ type: 'end', id: event.id });
        return;
    }
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], bundlePolicy: 'max-bundle' });
    const channel = pc.createDataChannel('camvoryx');
    pc.addTransceiver('video', { direction: 'recvonly' });
    const audio = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const connection = { id: event.id, pc, channel, audio, received: new MediaStream(), pendingIce: [], mic: null };
    call = connection;
    if (event.battery != null) battery = event.battery;
    channel.onopen = () => {
        if (call !== connection) return;
        control({ type: 'inspect' });
        setTimeout(() => { if (call === connection && !receivedQuality) control({ type: 'inspect' }); }, 1000);
    };
    channel.onmessage = async event => {
        try {
            const payload = event.data instanceof Blob ? await event.data.text() : event.data;
            if (call !== connection || typeof payload !== 'string' || payload.length > 2000) return;
            const message = JSON.parse(payload);
            connection.lastControlType = message.type;
            controlResult(connection, message);
        } catch {}
    };
    pc.ontrack = event => {
        if (call !== connection) return;
        connection.received.addTrack(event.track);
        if (video.srcObject !== connection.received) video.srcObject = connection.received;
        video.play().catch(() => {});
        if (event.track.kind === 'video') enhancement.start(enhancementMode());
    };
    pc.onicecandidate = event => { if (call === connection && event.candidate) send({ type: 'ice', id: connection.id, candidate: event.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
        if (call !== connection) return;
        if (pc.connectionState === 'connected') {
            clearTimeout(watchTimer);
            watchTimer = null;
            clearTimeout(connection.disconnect);
            hasPlayed = true;
            recovering = false;
            retryCount = 0;
            status('live');
            native('log', { event: 'live' });
            if (connection.timingTimer === undefined) {
                connection.timingTimer = setTimeout(() => samplePlaybackTiming(connection), 0);
            }
        } else if (pc.connectionState === 'disconnected') {
            stopMicrophone(connection);
            controls = {};
            video.muted = true;
            status('reconnecting');
            clearTimeout(connection.disconnect);
            connection.disconnect = setTimeout(() => { if (call === connection) fail(); }, 4000);
        } else if (pc.connectionState === 'failed') fail();
    };
    try {
        await pc.setLocalDescription(await pc.createOffer());
        if (call === connection) send({ type: 'offer', id: connection.id, sdp: pc.localDescription.sdp });
    } catch { if (call === connection) fail(); }
}

async function samplePlaybackTiming(connection) {
    try {
        const report = await connection.pc.getStats();
        if (call !== connection) return;
        const inbound = [...report.values()].find(item => item.type === 'inbound-rtp' && item.kind === 'video');
        const transport = report.get(inbound?.transportId);
        const pair = report.get(transport?.selectedCandidatePairId);
        const previous = connection.timingStats;
        connection.timingStats = inbound;
        if (inbound && previous?.id === inbound.id) {
            const averageMs = (duration, count) => {
                const samples = inbound[count] - previous[count];
                const seconds = inbound[duration] - previous[duration];
                return samples > 0 && seconds >= 0 ? Math.round(1000 * seconds / samples) : undefined;
            };
            native('videoTiming', {
                buffer: averageMs('jitterBufferDelay', 'jitterBufferEmittedCount'),
                decode: averageMs('totalDecodeTime', 'framesDecoded'),
                rtt: Number.isFinite(pair?.currentRoundTripTime) ? Math.round(1000 * pair.currentRoundTripTime) : undefined,
                mode: enhancementMode()
            });
        }
    } catch {
        // A peer can close while getStats is in flight.
    }
    if (call === connection) connection.timingTimer = setTimeout(() => samplePlaybackTiming(connection), 8000);
}

async function signalMessage(event) {
    if (event.type === 'devices') {
        devices.clear();
        for (const device of event.devices || []) devices.set(device.id, device);
        renderLobby();
        if (selected && devices.has(selected.id)) {
            selected = devices.get(selected.id);
            if (selected.battery != null) battery = selected.battery;
            paintControls();
        }
        scheduleWatch();
    } else if (event.type === 'session') await connectSession(event);
    else if (event.type === 'unavailable') fail();
    else if (call && event.id === call.id) {
        const current = call;
        try {
            if (event.type === 'answer') {
                await current.pc.setRemoteDescription({ type: 'answer', sdp: event.sdp });
                for (const candidate of current.pendingIce.splice(0)) await current.pc.addIceCandidate(candidate);
            } else if (event.type === 'ice') {
                if (current.pc.remoteDescription) await current.pc.addIceCandidate(event.candidate);
                else if (current.pendingIce.length < 128) current.pendingIce.push(event.candidate);
            } else if (event.type === 'end') {
                if (event.reason === 'closed') {
                    closeCall(false);
                    hasPlayed = false;
                    recovering = false;
                    retryCount = 0;
                    if (selected) status('failed');
                } else if (hasPlayed || recovering) recoverStream(false, 'remote-interruption');
                else fail();
            }
        } catch { if (call === current && event.type !== 'ice') fail(); }
    }
}

function control(data) {
    if (!call || call.channel.readyState !== 'open') return false;
    try { call.channel.send(JSON.stringify(data)); return true; }
    catch { return false; }
}

function controlResult(connection, data) {
    if (data.type === 'battery') battery = data;
    else if (data.type === 'controls') {
        if (['sd', 'hd'].includes(data.quality)) receivedQuality = data.quality;
        controls = data;
        video.muted = data.listen !== true;
        if (!video.muted) video.play().catch(() => {});
        if (data.reason) showToast(String(data.reason).slice(0, 150));
        if (!data.talk) stopMicrophone(connection);
    }
    paintControls();
}

function toggleSdHdButton() {
    requestedQuality = requestedQuality === 'sd' ? 'hd' : 'sd';
    localStorage.setItem('quality', requestedQuality);
    if (receivedQuality) {
        if (!control({ type: 'quality', quality: requestedQuality })) showToast('Kalite tercihi bağlantı kurulunca gönderilecek.');
    } else if (serverReady) beginWatch();
    paintControls();
}

function toggleRemoteFlash() { control({ type: 'flash', enabled: !controls.flash }); }
function toggleListenAudio() { control({ type: 'listen', enabled: !controls.listen }); }

function stopMicrophone(connection) {
    if (!connection?.mic) return;
    connection.mic.stop();
    connection.mic = null;
    connection.audio.sender.replaceTrack(null).catch(() => {});
}

async function toggleTalkbackMic() {
    const connection = call;
    if (!connection || micPending) return;
    if (connection.mic || controls.talk) {
        stopMicrophone(connection);
        control({ type: 'talk', enabled: false });
        return;
    }
    micPending = true;
    let track;
    try {
        const audio = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        track = audio.getAudioTracks()[0];
        if (call !== connection || !controls.talkAvailable) { track.stop(); return; }
        await connection.audio.sender.replaceTrack(track);
        if (call !== connection || !control({ type: 'talk', enabled: true })) { track.stop(); return; }
        connection.mic = track;
    } catch (error) {
        track?.stop();
        const permission = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
        showToast(permission ? 'Konuşmak için mikrofon iznini ver.' : 'Mikrofon açılamadı. Cihazdaki ses girişini kontrol et.');
    } finally {
        micPending = false;
        paintControls();
    }
}

function fit() {
    const quarterTurn = Math.abs(rotation) % 180 === 90;
    frame.style.width = (quarterTurn ? stage.clientHeight : stage.clientWidth) + 'px';
    frame.style.height = (quarterTurn ? stage.clientWidth : stage.clientHeight) + 'px';
    frame.style.transform = `translate(-50%, -50%) rotate(${rotation}deg)`;
}

function rotateVideoViewport(delta) {
    rotation = (rotation + delta + 360) % 360;
    fit();
    paintControls();
}
function toggleFullscreenStream() { setFullscreenMode(!state.isFullscreen); }
setFullscreenMode = enabled => {
    originalFullscreen(enabled);
    document.body.classList.toggle('stream-fullscreen', enabled);
    $('btnFullscreen').setAttribute('aria-label', enabled ? 'Tam ekrandan çık' : 'Tam ekran');
    $('btnFullscreen').setAttribute('aria-pressed', enabled);
    native('fullscreen', { enabled });
    requestAnimationFrame(fit);
};

function paintControls() {
    $('btnToggleQuality').textContent = requestedQuality.toUpperCase();
    $('btnToggleQuality').setAttribute('aria-label', requestedQuality.toUpperCase() + ' tercihi · değiştir');
    $('btnToggleQuality').classList.toggle('bg-sky-700', requestedQuality === 'hd');
    $('btnToggleQuality').disabled = !selected;
    const enabled = call?.channel.readyState === 'open' && state.streamState === 'live';
    for (const [button, badge, active, available] of [
        ['btnFlash', 'hudFlashIndicator', controls.flash, controls.torchAvailable],
        ['btnHeadphones', 'hudListenIndicator', controls.listen, controls.listenAvailable],
        ['btnMic', 'hudTalkIndicator', controls.talk, controls.talkAvailable]
    ]) {
        const el = $(button);
        el.disabled = !enabled || !available || button === 'btnMic' && micPending;
        el.setAttribute('aria-pressed', active === true);
        el.classList.toggle('bg-sky-700', active === true);
        $(badge).classList.toggle('hidden', !active);
    }
    const angle = rotation + '°';
    $('streamAngleFooter').textContent = angle;
    $('hudRotationBadge').textContent = angle;
    $('hudRotationBadge').classList.toggle('hidden', !rotation);
    const dimensions = video.videoWidth ? video.videoWidth + '×' + video.videoHeight : 'Görüntü bekleniyor';
    $('hudQualityDisplay').textContent = (receivedQuality ? receivedQuality.toUpperCase() + ' · ' : '') + dimensions;
    $('hudBattery').textContent = batteryText(battery);
    $('streamTelemetrySubtitle').textContent = dimensions + ' · ' + batteryText(battery);
}

function updateAppearanceSliders() {
    $('bgOpacityVal').textContent = $('bgOpacitySlider').value + '%';
    $('panelAlphaVal').textContent = $('panelAlphaSlider').value + '%';
    $('customWallpaperLayer').style.opacity = $('bgOpacitySlider').value / 100;
    document.body.style.setProperty('--panel-alpha', $('panelAlphaSlider').value / 100);
}
function setPresetWallpaper(url) {
    if (!presets.includes(url)) return;
    localStorage.setItem('wallpaper', url);
    $('customWallpaperLayer').style.backgroundImage = url ? `url("${url}")` : 'none';
}
toggleTheme = () => {
    originalTheme();
    localStorage.setItem('theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light');
};

let updateAction = 'verifyUpdate';
function advanceUpdateFlow() { native(updateAction); }
function paintUpdate(data) {
    updateAction = data.state === 'found' ? 'downloadUpdate' : data.state === 'verified' ? 'installUpdate' : 'verifyUpdate';
    $('updateActionBtn').textContent = ({ found: 'İndir', download: 'İndiriliyor…', checking: 'Denetleniyor…', verified: 'Kur' })[data.state] || 'Güncellemeyi denetle';
    $('updateActionBtn').disabled = ['download', 'checking'].includes(data.state);
    $('updateDescText').textContent = data.text || ({
        checking: 'GitHub Releases kontrol ediliyor.', found: `Watcher ${data.version} hazır.`,
        download: 'İndirme tamamlanınca APK doğrulanacak.', verified: 'APK doğrulandı.', current: 'Daha yeni sürüm bulunamadı.'
    })[data.state] || 'Güncellemeyi yeniden denetle.';
    $('downloadProgressWrap').classList.toggle('hidden', data.state !== 'download');
    $('downloadPercentLabel').textContent = (data.percent ?? 0) + '%';
    $('downloadProgressBar').style.width = (data.percent ?? 0) + '%';
}

const enhancementMode = () => localStorage.getItem('enhancement') || 'off';
let automaticRecovery = true;
const automationForm = $('watcherAutomation');
let automationDraft = false;
automationForm.addEventListener('input', () => { automationDraft = true; });
automationForm.addEventListener('submit', event => {
    event.preventDefault();
    const inputs = automationForm.elements;
    automationDraft = false;
    native('watcherSettings', { reconnect: inputs.reconnect.checked, screen: inputs.screen.checked,
        visibleSeconds: Number(inputs.visibleSeconds.value), dimSeconds: Number(inputs.dimSeconds.value) });
});
$('wifiSettings').addEventListener('click', () => native('wifiSettings'));

window.camvoryxEvent = (type, data) => {
    switch (type) {
        case 'init':
            $('headerVersion').textContent = 'v' + data.version;
            $('updateStatusTag').textContent = 'v' + data.version;
            if (data.wallpaper && localStorage.getItem('wallpaper') === 'user-wallpaper.jpg') setPresetWallpaper('user-wallpaper.jpg');
            break;
        case 'account':
            state.isAuthenticated = Boolean(data.username);
            $('loggedInUserLabel').textContent = data.username || '';
            $('authScreen').classList.toggle('hidden', state.isAuthenticated);
            $('mainAppShell').classList.toggle('hidden', !state.isAuthenticated);
            if (!state.isAuthenticated) { devices.clear(); serverReady = false; exitStreamToLobby(); renderLobby(); }
            break;
        case 'authBusy': $('authSubmitBtn').disabled = data.busy; break;
        case 'watcherSettings': {
            automaticRecovery = data.reconnect;
            if (!automaticRecovery && recovering) recoverStream(false);
            if (!automationDraft) {
                const inputs = automationForm.elements;
                inputs.reconnect.checked = data.reconnect;
                inputs.screen.checked = data.screen;
                inputs.visibleSeconds.value = data.visibleSeconds;
                inputs.dimSeconds.value = data.dimSeconds;
            }
            break;
        }
        case 'server':
            serverReady = data.online === true;
            $('headerServerText').textContent = serverReady ? 'Ubuntu: Bağlı' : 'Ubuntu: Bağlanıyor';
            $('headerServerDot').classList.toggle('bg-emerald-500', serverReady);
            renderLobby();
            if (!serverReady && selected && (call || watchTimer || recovering)) recoverStream(false, 'signal-lost');
            else if (serverReady) scheduleWatch();
            break;
        case 'signal': signalMessage(data).catch(fail); break;
        case 'permissions':
            state.permissions.forEach(permission => { permission.granted = data[permission.id] === true; });
            renderPermissions();
            break;
        case 'thermal': enhancement.setThermal(data.value); break;
        case 'foreground': if (!data.value) exitStreamToLobby(); break;
        case 'wallpaper':
            setPresetWallpaper('user-wallpaper.jpg');
            $('customWallpaperLayer').style.backgroundImage = 'url("user-wallpaper.jpg?t=' + Number(data.stamp) + '")';
            break;
        case 'message': showToast(data.text); break;
        case 'update': paintUpdate(data); break;
        case 'back':
            if (state.isFullscreen) setFullscreenMode(false);
            else if (state.activeView !== 'lobby') switchMainSection('lobby');
            else native('finish');
            break;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const wallpaper = localStorage.getItem('wallpaper') ?? 'wall-0.jpg';
    if (wallpaper !== 'user-wallpaper.jpg') setPresetWallpaper(wallpaper);
    if (localStorage.getItem('theme') === 'light') originalTheme();
    for (const id of ['bgOpacitySlider', 'panelAlphaSlider']) {
        $(id).value = localStorage.getItem(id) ?? $(id).value;
        $(id).addEventListener('change', () => localStorage.setItem(id, $(id).value));
    }
    updateAppearanceSliders();
    enhancement = new WatcherEnhancement(video, $('enhancedVideo'), message => {
        $('enhancementStatus').textContent = message;
        if (message.includes('gösteriliyor')) native('log', { event: 'enhancement-fallback' });
    });
    document.querySelectorAll('[name="enhancement"]').forEach(input => {
        input.checked = input.value === enhancementMode();
        input.addEventListener('change', () => {
            localStorage.setItem('enhancement', input.value);
            enhancement.start(input.value);
        });
    });
    video.addEventListener('resize', paintControls);
    new ResizeObserver(fit).observe(stage);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && call?.mic) { stopMicrophone(call); control({ type: 'talk', enabled: false }); }
    });
    renderLobby();
    renderPermissions();
    native('init');
});
