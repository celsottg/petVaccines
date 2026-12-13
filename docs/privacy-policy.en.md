# Vacinas do Pet privacy policy

[Português](privacy-policy.md) · English

Effective December 13, 2026

**Your pets’ vaccination records stay on your device.** You can use Vacinas do Pet for Android offline without an account. The app does not send records to the developer, sell data, display ads or use trackers or analytics.

**Celso Tadeu Terra Gonçalves** is responsible for the app. For privacy questions, email [contato@simplifica.systems](mailto:contato@simplifica.systems).

## What the app stores and why

- **Pet profile.** The app uses your pet’s name, species, breed, sex, date of birth, photo and, if applicable, the reason and date you archived the profile to identify the vaccination card and organize its history.
- **Vaccinations.** The app uses the vaccine name, vaccination date and next dose date to show upcoming and overdue doses and schedule reminders. Records can include the batch, brand, clinic, veterinarian’s name and registration number (CRMV), notes and photos of vaccination certificates. Avoid adding unnecessary personal information.
- **Preferences.** The app stores warning intervals, reminder settings and the dates of changes and backups. It reads the device clock and time zone to calculate local dates without using GPS location.

## Photos and reminders

When you tap **Tirar foto** (Take a photo), you can allow camera access. Alternatively, use **Escolher da galeria** (Choose from gallery). The system picker provides the selected image without giving the app general access to your gallery. The app saves a JPEG copy of each photo you take or select this way, up to 2,048 pixels on its longest side without requesting the original metadata. The image in your gallery remains unchanged.

On Android 13 and later, the app requests notification permission when you first save a vaccination with a next dose date. Your device schedules reminders locally for 9 a.m. without a push notification server. **Your pet’s name and the vaccine name may appear on your lock screen.** You can hide the content or turn off notifications in Android settings. You can use the vaccination card even if you decline permissions.

The Android release does not have permission to open internet connections. The `ACCESS_NETWORK_STATE` permission allows it to check connectivity. The app uses system emoji without requesting font downloads. Android can also restore reminders after a restart (`RECEIVE_BOOT_COMPLETED`), briefly keep the device awake (`WAKE_LOCK`) and vibrate (`VIBRATE`). The camera and notification permissions are `CAMERA` and `POST_NOTIFICATIONS`.

## PDF, backup and sharing

**Exportar PDF** (Export PDF) creates a vaccination card for one pet with its vaccinations and available certificate photos. **Fazer backup agora** (Back up now) creates a ZIP file with all pets, including archived profiles, records, preferences and available photos. **The ZIP file is not encrypted.** Anyone with the file can read it.

The app creates these files on your device. You choose where to save them or whom to share them with in the system share menu. The person or service you choose receives a copy and may keep it under their own practices. The app you choose may use the internet, including to access cloud files. Check the recipient and protect your files.

To restore a backup, select a file you trust. The app reads it on your device and replaces your current records with those in the file after you confirm.

If the app already uses a photo with the same filename in the destination folder, it keeps the local copy. The app does not reprocess the photos it copies from the ZIP file, so they retain the resolution and any metadata stored in the archive.

Android’s automatic cloud backup is disabled for the app. Some manufacturers allow direct transfers between devices when setting up a new phone.

## How long data stays and how to delete it

Records stay in the app’s internal storage until you delete them, restore another backup, clear app data or uninstall the app. **Archiving a pet keeps its history.** You can correct active records or delete data in the app. To remove all app data from your device, clear storage for Vacinas do Pet in Android settings or uninstall the app. The developer has no copy from which to recover your records.

Temporary files, including PDFs and backups, may remain in the cache. The app tries to remove earlier files the next time you export the same type. You can also clear the cache in Android settings. Deleting app data leaves gallery originals and copies already saved or sent elsewhere intact. Delete those copies separately at each destination.

## Browsing and contact

In **Ajustes e sobre** (Settings and about), you can read this policy offline. The copy in the app matches the installed version. If you choose to open the online policy or the [source code](https://github.com/celsottg/petVaccines), your browser will use the internet. The app includes no vaccination records in the links. GitHub hosts the pages and logs the IP addresses of GitHub Pages visitors for security. See [GitHub’s privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

If you email the developer, they receive your email address, display name and any content you choose to send. Email services handle this information, which the developer uses to respond to and follow up on your request. Messages are kept as long as needed to handle your request and meet legal obligations. Avoid sending backups, photos or certificates and do not post personal information in public project discussions.

## Your rights and policy changes

To exercise your rights under [Article 18 of Brazil’s General Data Protection Law (LGPD)](https://www2.camara.leg.br/legin/fed/lei/2018/lei-13709-14-agosto-2018-787077-normaatualizada-pl.html), email [contato@simplifica.systems](mailto:contato@simplifica.systems). For example, you may request confirmation of processing, access, corrections, information about sharing and, where applicable, deletion or withdrawal of consent. The developer can only act directly on requests about data they have received.

The app is for pet owners and is not directed at children. If this policy changes, the new version will be available on the online policy page with an updated effective date.
