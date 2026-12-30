# WhiteDon zekât ödeme akışı için uygulama talimatı

Mevcut Next.js uygulamasında zekât bağışçısının seçtiği kampanyayı veya hesapladığı tutarı kaybetmeden ödemeye ilerlemesini sağla. Önce AGENTS.md ve mevcut hesaplama, ödeme, yıllık dönem ve makbuz kodunu oku. Devnet ve test sağlayıcısı sınırlarını koru.

1. Ana sayfa, zekât merkezi, kişisel hesaplama sonucu ve kampanya sayfasından ortak bir tek seferlik ödeme ekranı aç. Kampanyadan gelindiyse seçimi, hesaplayıcıdan gelindiyse geçerli USD sent tutarını taşı. Varlıkları ve tutarı URL'ye yazma. Oturum taslağı süreli olsun ve süresi geçen veya bozuk girdiyi reddet.
2. Sırayla kampanya, tutar, yöntem ve onay göster. Kapanmış, doğrulanmamış, hedefi dolmuş veya uygun olmayan alıcıyı seçme. Örnekleri açıkça işaretle. Veri yükleniyor, hata ve boş listeyi ayır. Başka bir alıcıya sessiz geçiş yapma. Yenileme ve alternatif seçim sun.
3. Kişisel tek seferlik ödeme için niyet ve ödeme vadesi onayı al. Solana devnet'te KIND.zakat, kampanya kimliği, doğru token, preflight ve zincir onayını kullan. Yalnızca onaydan sonra başarı ve takip bağlantısı göster. İmza gönderilmiş ve sonuç belirsizse otomatik tekrarlama. İptalde seçimleri koru. Kullanıcıya hangi verilerin herkese açık olduğunu bildir.
4. Yıllık takip, vekâlet, demo ve bölüştürme akışlarını ayrı tut. Tek seferlik işlemi yıllık borçtan otomatik düşme. Bağlantı değiştiğinde seçili sekme kalsın, önceki cüzdanın imza onayı taşınmasın.
5. Kart ve Aani testlerinde kampanya kimliği ve tam sent dönüşümünü koru. Yalnızca sunucuda izinli örnekler için teklif üret. Onay ve makbuzda alıcıyı göster. Kart kaydını Solana makbuzu gibi sunma. Canlı para aktarımını açma.
6. Mobil ve masaüstünde tutar aktarımı, alıcı seçimi, geçersiz değer, tutar sınırı, yenileme, bağlantı adımı, kampanya kapanması, makbuz yolu ve kart teklifi için uygun otomatik kontrolleri çalıştır. Gerçek ödeme yapma. Test edilmemiş imza ve sağlayıcı adımlarını raporla.
