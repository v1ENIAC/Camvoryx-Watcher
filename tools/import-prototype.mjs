import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

let html = (await readFile(process.argv[2], 'utf8')).replaceAll('\r\n', '\n');
const assets = resolve('app/src/main/assets/watcher');
const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const source = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const retained = ['toggleTheme', 'setAuthMode', 'togglePasswordVisibility', 'switchMainSection', 'setStreamConnectionState',
    'setFullscreenMode', 'renderPermissions', 'showToast'];
const functions = retained.map(name => {
    const match = source.match(new RegExp('^    function ' + name + '\\([\\s\\S]*?^    }$', 'm'));
    if (!match) throw new Error('Prototype function missing: ' + name);
    return match[0];
}).join('\n\n');
html = html.replace(/<script src=[^>]+><\/script>\s*/g, '')
    .replace(/<link [^>]*https:\/\/fonts[^>]*>\s*/g, '')
    .replace(/<script>[\s\S]*?<\/script>/g, '')
    .replace(/<style>[\s\S]*?<\/style>/, '<link rel="stylesheet" href="tailwind.css"><link rel="stylesheet" href="prototype.css"><link rel="stylesheet" href="android.css">')
    .replace(/<aside [\s\S]*?<\/aside>\s*/, '')
    .replace(/ value="(?:eniac_studio|••••••••••••|Oturma Odası İzleyicisi)"/g, '')
    .replace(/(<input id="registerDeviceName"[^>]*?) value="[^"]*"/, '$1')
    .replace('>v1.0.4</span>', ' id="headerVersion"></span>')
    .replace('v1.0.4 Yüklü', 'Sürüm denetimi')
    .replace('>eniac_studio</span> • 3/5 Cihaz', '></span>')
    .replace('>08:11</span>', '>Camvoryx</span>')
    .replace(/<button onclick="restoreSampleBroadcasters\(\)"[\s\S]+?<\/button>/, '')
    .replace(/<div id="systemModalBackdrop"[\s\S]+?(?=<!-- TOAST BİLDİRİM ÇUBUĞU)/, '')
    .replace('<input type="checkbox" checked class="w-4 h-4 rounded accent-sky-500" />', '<span aria-hidden="true" class="text-sky-500 font-bold">✓</span>')
    .replace(/<div id="rotatableVideoCanvas"[\s\S]*?(?=<!-- DURUM OVERLAY: BAĞLANIYOR)/,
        '<div id="rotatableVideoCanvas"><video id="remoteVideo" autoplay playsinline muted></video><canvas id="enhancedVideo" hidden></canvas></div>\n\n            ')
    .replace('SD (480p • 15 FPS)', 'Görüntü bekleniyor')
    .replace('Alınan: 720p • 10 FPS', 'Görüntü bekleniyor')
    .replace('Salon Kamera Düğümü</div>', 'Vision</div>')
    .replace('<span id="hudRotationBadge"', '<span id="hudBattery" class="px-2 py-1 rounded-full bg-black/60 text-[10px] font-bold text-white">Pil —</span><span id="hudRotationBadge"')
    .replace('id="btnRotate" onclick="rotateVideoViewport()" title="Görüntüyü 90° Döndür"',
        'id="btnRotate" onclick="rotateVideoViewport(90)" title="Sağa döndür" aria-label="Sağa döndür"')
    .replace('<!-- 6. TAM EKRAN', `<button id="btnRotateLeft" onclick="rotateVideoViewport(-90)" title="Sola döndür" aria-label="Sola döndür" class="w-10 h-11 rounded-[18px] bg-white/10 text-slate-200 flex items-center justify-center"><svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 12a9 9 0 1 1 9 9M3 7v5h5"/></svg></button>\n                <!-- 6. TAM EKRAN`)
    .replace('title="SD / HD Kalite Geçişi"', 'title="SD/HD tercihini değiştir" aria-label="SD/HD tercihini değiştir"')
    .replace('title="Yayıncı Flaşını Aç/Kapat"', 'title="Flaş" aria-label="Flaş"')
    .replace('title="Yayıncı Ortamını Dinle"', 'title="Ortamı dinle" aria-label="Ortamı dinle"')
    .replace('title="Yayıncı Hoparlörüne Ses Ver"', 'title="Vision hoparlörüne konuş" aria-label="Vision hoparlörüne konuş"')
    .replace('title="Tam Ekran Modu"', 'title="Tam ekran" aria-label="Tam ekran"')
    .replace('title="Yayını Kapat"', 'title="Yayını kapat" aria-label="Yayını kapat"')
    .replace('<!-- GÖRÜNÜM & ARKA PLAN KAYDIRICILARI -->', `<section class="glass-panel rounded-[26px] p-4 bg-white/85 border border-slate-200/80 space-y-3">
            <h3 class="text-sm font-bold">Görüntü iyileştirme</h3>
            <fieldset class="flex flex-wrap items-center gap-2 text-xs">
              <legend class="sr-only">İyileştirme modu</legend>
              <label><input type="radio" name="enhancement" value="off" checked> Kapalı</label>
              <label><input type="radio" name="enhancement" value="strong"> Güçlü</label>
              <label><input type="radio" name="enhancement" value="ai"> AI ile düzeltme</label>
            </fieldset>
            <p id="enhancementStatus" class="text-xs text-slate-500 dark:text-slate-400">İyileştirme izleyici cihazda uygulanır.</p>
          </section>
          <!-- GÖRÜNÜM & ARKA PLAN KAYDIRICILARI -->`)
    .replace('</body>', '<script src="prototype.js"></script><script src="enhancement.js"></script><script src="android.js"></script></body>');

['1618005182384-a83a8bd57fbe', '1557683316-973673baf926', '1579546929518-9e396f3cc809'].forEach((photo, index) => {
    html = html.replaceAll(new RegExp('https://images\\.unsplash\\.com/photo-' + photo + '\\?[^\'" ]+', 'g'), 'wall-' + index + '.jpg');
});
await writeFile(resolve(assets, 'index.html'), html.replace(/[ \t]+$/gm, '').trimEnd() + '\n');
await writeFile(resolve(assets, 'prototype.css'), style.trim() + '\n');
await writeFile(resolve(assets, 'prototype.js'), functions.trim() + '\n');
