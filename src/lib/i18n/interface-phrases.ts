import type { Language } from "./translations";

// Common interface phrases are available immediately, including on browsers
// without an on-device translation model.
const rows: string[][] = [
  ["SEWA JEEP PANTAI SUKAMADE","Sukamade Beach Jeep Rental","苏卡马德海滩吉普车租赁","Location de Jeep à la plage de Sukamade","Jeep-Vermietung am Sukamade-Strand","Noleggio Jeep per la spiaggia di Sukamade","Sewa Jeep Pantai Sukamade","Aluguer de Jeep na praia de Sukamade","Аренда джипа на пляже Сукамаде","Alquiler de Jeep en la playa de Sukamade"],
  ["Sewa Harian Trooper + Sopir","Daily Trooper Rental with Driver","Trooper日租（含司机）","Location journalière de Trooper avec chauffeur","Trooper-Tagesmiete mit Fahrer","Noleggio giornaliero Trooper con autista","Sewa harian Trooper dengan pemandu","Aluguer diário de Trooper com motorista","Посуточная аренда Trooper с водителем","Alquiler diario de Trooper con conductor"],
  ["Sewa Lepas Kunci Trooper","Self-drive Trooper Rental","Trooper自驾租赁","Location de Trooper sans chauffeur","Trooper-Selbstfahrermiete","Noleggio Trooper senza conducente","Sewa Trooper pandu sendiri","Aluguer de Trooper sem motorista","Аренда Trooper без водителя","Alquiler de Trooper sin conductor"],
  ["SEWA JEEP BALURAN + FOTOGRAFER","Baluran Jeep Rental with Photographer","巴卢兰吉普车租赁（含摄影师）","Location de Jeep à Baluran avec photographe","Jeep-Miete in Baluran mit Fotograf","Noleggio Jeep a Baluran con fotografo","Sewa Jeep Baluran dengan jurugambar","Aluguer de Jeep em Baluran com fotógrafo","Аренда джипа в Балуране с фотографом","Alquiler de Jeep en Baluran con fotógrafo"],
  ["Kawah Ijen","Ijen Crater","伊真火山口","Cratère Ijen","Ijen-Krater","Cratere Ijen","Kawah Ijen","Cratera Ijen","Кратер Иджен","Cráter Ijen"],
  ["Taman Nasional Baluran","Baluran National Park","巴卢兰国家公园","Parc national de Baluran","Nationalpark Baluran","Parco nazionale di Baluran","Taman Negara Baluran","Parque Nacional de Baluran","Национальный парк Балуран","Parque Nacional de Baluran"],
  ["Hutan De Djawatan","De Djawatan Forest","德贾瓦坦森林","Forêt de De Djawatan","De-Djawatan-Wald","Foresta De Djawatan","Hutan De Djawatan","Floresta De Djawatan","Лес Де-Джаватан","Bosque De Djawatan"],
  ["Pantai Sukamade","Sukamade Beach","苏卡马德海滩","Plage de Sukamade","Sukamade-Strand","Spiaggia di Sukamade","Pantai Sukamade","Praia de Sukamade","Пляж Сукамаде","Playa de Sukamade"],
  ["Kembali ke katalog","Back to catalogue","返回目录","Retour au catalogue","Zurück zum Katalog","Torna al catalogo","Kembali ke katalog","Voltar ao catálogo","Вернуться в каталог","Volver al catálogo"],
  ["Ringkasan trip","Trip summary","行程摘要","Résumé du voyage","Reiseübersicht","Riepilogo viaggio","Ringkasan perjalanan","Resumo da viagem","Сводка поездки","Resumen del viaje"],
  ["Kontak pemesan","Booking contact","预订联系人","Contact de réservation","Buchungskontakt","Contatto della prenotazione","Hubungan tempahan","Contacto da reserva","Контакт бронирования","Contacto de la reserva"],
  ["Nomor WhatsApp","WhatsApp number","WhatsApp号码","Numéro WhatsApp","WhatsApp-Nummer","Numero WhatsApp","Nombor WhatsApp","Número WhatsApp","Номер WhatsApp","Número de WhatsApp"],
  ["Alamat email","Email address","电子邮箱地址","Adresse e-mail","E-Mail-Adresse","Indirizzo email","Alamat e-mel","Endereço de e-mail","Адрес электронной почты","Dirección de correo electrónico"],
  ["Kirim pengajuan","Submit request","提交申请","Envoyer la demande","Anfrage senden","Invia richiesta","Hantar permohonan","Enviar pedido","Отправить заявку","Enviar solicitud"],
  ["Pilih tanggal","Select date","选择日期","Choisir la date","Datum wählen","Scegli data","Pilih tarikh","Selecionar data","Выбрать дату","Elegir fecha"],
  ["Jumlah peserta","Number of guests","人数","Nombre de participants","Teilnehmerzahl","Numero di partecipanti","Bilangan peserta","Número de participantes","Количество участников","Número de participantes"],
  ["Pilih tanggal dan jumlah peserta.","Select a date and number of guests.","请选择日期和人数。","Choisissez une date et le nombre de participants.","Wählen Sie Datum und Teilnehmerzahl.","Seleziona data e numero di partecipanti.","Pilih tarikh dan bilangan peserta.","Selecione a data e o número de participantes.","Выберите дату и количество участников.","Selecciona la fecha y el número de participantes."],
  ["Dapat dipilih","Selectable","可选择","Disponible","Auswählbar","Selezionabile","Boleh dipilih","Disponível","Доступно","Disponible"],
  ["Tutup","Closed","关闭","Fermé","Geschlossen","Chiuso","Tutup","Fechado","Закрыто","Cerrado"],
  ["Reset","Reset","重置","Réinitialiser","Zurücksetzen","Reimposta","Tetapkan semula","Redefinir","Сброс","Restablecer"],
  ["Hari Ini","Today","今天","Aujourd'hui","Heute","Oggi","Hari ini","Hoje","Сегодня","Hoy"],
  ["Bulan Sebelumnya","Previous month","上个月","Mois précédent","Vorheriger Monat","Mese precedente","Bulan sebelumnya","Mês anterior","Предыдущий месяц","Mes anterior"],
  ["Bulan Berikutnya","Next month","下个月","Mois suivant","Nächster Monat","Mese successivo","Bulan berikutnya","Mês seguinte","Следующий месяц","Mes siguiente"],
  ["Lokasi penjemputan","Pickup location","接送地点","Lieu de prise en charge","Abholort","Luogo di ritiro","Lokasi jemputan","Local de embarque","Место посадки","Lugar de recogida"],
  ["Simpan","Save","保存","Enregistrer","Speichern","Salva","Simpan","Guardar","Сохранить","Guardar"],
  ["Simpan perubahan","Save changes","保存更改","Enregistrer les modifications","Änderungen speichern","Salva modifiche","Simpan perubahan","Guardar alterações","Сохранить изменения","Guardar cambios"],
  ["Kembali","Back","返回","Retour","Zurück","Indietro","Kembali","Voltar","Назад","Volver"],
  ["Detail","Details","详情","Détails","Details","Dettagli","Butiran","Detalhes","Подробности","Detalles"],
  ["Tersedia","Available","可用","Disponible","Verfügbar","Disponibile","Tersedia","Disponível","Доступно","Disponible"],
  ["Tidak tersedia","Unavailable","不可用","Indisponible","Nicht verfügbar","Non disponibile","Tidak tersedia","Indisponível","Недоступно","No disponible"],
  ["Dipesan","Booked","已预订","Réservé","Gebucht","Prenotato","Ditempah","Reservado","Забронировано","Reservado"],
  ["Gratis","Free","免费","Gratuit","Kostenlos","Gratuito","Percuma","Grátis","Бесплатно","Gratis"],
  ["Nama lengkap","Full name","姓名","Nom complet","Vollständiger Name","Nome completo","Nama penuh","Nome completo","Полное имя","Nombre completo"],
  ["Kata sandi","Password","密码","Mot de passe","Passwort","Password","Kata laluan","Palavra-passe","Пароль","Contraseña"],
  ["Masuk dengan Google","Sign in with Google","使用 Google 登录","Se connecter avec Google","Mit Google anmelden","Accedi con Google","Log masuk dengan Google","Entrar com Google","Войти через Google","Iniciar sesión con Google"],
  ["Daftar","Register","注册","S'inscrire","Registrieren","Registrati","Daftar","Registar","Регистрация","Registrarse"],
  ["Keluar","Sign out","退出","Déconnexion","Abmelden","Esci","Log keluar","Sair","Выйти","Cerrar sesión"],
  ["Pesanan Saya","My bookings","我的订单","Mes réservations","Meine Buchungen","Le mie prenotazioni","Tempahan saya","Minhas reservas","Мои бронирования","Mis reservas"],
  ["Total biaya","Total cost","总费用","Coût total","Gesamtkosten","Costo totale","Jumlah kos","Custo total","Общая стоимость","Coste total"],
  ["Catatan (opsional)","Notes (optional)","备注（可选）","Notes (facultatif)","Notizen (optional)","Note (facoltative)","Catatan (pilihan)","Notas (opcional)","Примечания (необязательно)","Notas (opcional)"],
  ["Syarat & Ketentuan","Terms & Conditions","条款和条件","Conditions générales","Geschäftsbedingungen","Termini e condizioni","Terma dan syarat","Termos e condições","Условия использования","Términos y condiciones"],
  ["Booking","Book","预订","Réserver","Buchen","Prenota","Tempah","Reservar","Забронировать","Reservar"],
  ["Sewa Jeep Trooper Banyuwangi","Jeep Trooper Rental in Banyuwangi","巴纽旺宜 Jeep Trooper 租赁","Location de Jeep Trooper à Banyuwangi","Jeep Trooper Vermietung in Banyuwangi","Noleggio Jeep Trooper a Banyuwangi","Sewa Jeep Trooper Banyuwangi","Aluguer de Jeep Trooper em Banyuwangi","Аренда Jeep Trooper в Баньюванги","Alquiler de Jeep Trooper en Banyuwangi"],
  ["Cek ketersediaan","Check availability","查看可用性","Vérifier la disponibilité","Verfügbarkeit prüfen","Verifica disponibilità","Semak ketersediaan","Verificar disponibilidade","Проверить доступность","Comprobar disponibilidad"],
];
const codes: Language[] = ["id","en","zh","fr","de","it","ms","pt","ru","es"];
const phrases = new Map(rows.map(row => [row[0].toLocaleLowerCase("id"),row]));
export function interfacePhrase(text: string, language: Language) {
  return phrases.get(text.trim().toLocaleLowerCase("id"))?.[codes.indexOf(language)];
}
