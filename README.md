# Camvoryx Watcher

Android 11 ve sonrası için Camvoryx izleyicisi. Verilen HTML prototipi uygulamanın yerel arayüzüdür. Ubuntu hesap ve WebRTC eşleşmesini yönetir. Medya ve yayın kumandaları kurulan doğrudan oturumdan geçer.

## Derleme

JDK 17 veya 21 ve Android SDK 35 ile `./gradlew :app:assembleDebug` çalıştırılır. Varsayılan gateway `https://projecttienediagadv.net.tr/camvoryx-api`. Farklı HTTPS adresi için `-PcamvoryxGateway=…` kullanılabilir.

HTML değişiklikleri `node tools/import-prototype.mjs PROTOTIP.html` ile aktarılır. Tailwind 3.4.17, `tools/tailwind.cjs` ve `tools/tailwind.css` ile yerel CSS üretir.

## İzleme

- SD/HD düğmesi Vision’a bir kalite grubu tercihi gönderir. Vision, mevcut kameranın izin verdiği çözünürlüğü ve FPS’yi seçer. Watcher ekranda alınan görüntünün gerçek boyutunu gösterir.
- Flaş, ortam dinleme ve Vision hoparlörüne konuşma için Vision 0.2.0 kullanılır. Ortam dinlemek için Vision’da mikrofon etkin olmalıdır. Konuşma yalnızca Watcher mikrofon düğmesiyle başlatılır.
- Video ve iyileştirilmiş görüntü, normal ve tam ekranda kırpılmadan sığdırılır. Sağa ve sola döndürme video katmanına uygulanır. Tam ekranda bütün kumandalar görünür.
- `Güçlü` mod WebGL2 keskinleştirme uygular. `AI ile düzeltme`, ücretsiz ve yerel Anime4K Restore CNN Soft S modelini kullanır. Model anime ve çizgi içeriklerine göre eğitilmiştir. Gerçek kamera görüntüsünde sonuç sahneye göre değişebilir. GPU veya cihaz sıcaklığı izin vermediğinde orijinal görüntü oynatılır. [Model ve lisansı](https://github.com/bloc97/Anime4K/blob/v4.0.1/glsl/Restore/Anime4K_Restore_CNN_Soft_S.glsl)

## Güncelleme

Uygulama kendi [GitHub Releases](https://github.com/v1ENIAC/Camvoryx-Watcher/releases) deposunu denetler. Sürüm, imzalı APK ve `watcher-update.json` manifesti içerir. `Kur` adımından önce APK’nın özeti, paket kimliği, sürümü ve imzası doğrulanır.
