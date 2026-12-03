# ALINA 24 · Party playlist

Мобильный статический сайт + Cloudflare Worker. Гости не получают OAuth-токен и не могут удалять треки. Код доступа проверяется на сервере. Сессия на 12 часов хранится в памяти вкладки. Ограничения запросов по IP снижают риск перебора, но шестизначный код не является сильным паролем.

## GitHub Pages

Settings → Pages → Deploy from a branch → main → /docs → Save.
Адрес: https://alivka-oko.github.io/party-playlist/

## Яндекс Музыка

Целевой плейлист: https://music.yandex.ru/playlists/10f998b2-0487-b55b-8ce6-3ec3969c86fe

Получить OAuth-токен локально через неофициальную библиотеку yandex-music: https://ym.marshal.dev/token/
Владелец токена должен владеть плейлистом. Не присылать токен в чат, не хранить его в Git. Он может давать доступ шире одного плейлиста. Желательно использовать отдельный аккаунт. После праздника отозвать токен.

В worker/wrangler.toml установить числовые YM_UID (владелец) и YM_PLAYLIST_KIND (внутренний ID плейлиста, не UUID). ALLOWED_ORIGIN уже указан.

## Cloudflare

С установленным Node.js из корня проекта:

```sh
cd worker
npx wrangler@latest login
npx wrangler@latest deploy
npx wrangler@latest secret put PARTY_PASSWORD
npx wrangler@latest secret put SESSION_SECRET
npx wrangler@latest secret put YM_TOKEN
```

Ввести согласованный код вечеринки, случайный секрет (openssl rand -hex 32) и токен соответственно по запросу Wrangler. До настройки сервер отвечает 503. В docs/config.js установить URL Worker без завершающего слеша и закоммитить изменение. Не публиковать секреты.

## Ограничения

Неофициальный API; реальная авторизация и доступность API из сети Cloudflare ещё не проверены. Перед отправкой гостям проверить вход, поиск, добавление, дубль и доступ без VPN. Треки добавляются в начало списка; при 500 треках добавление отключается. Смена SESSION_SECRET завершает действующие сессии. После праздника удалить Worker или отозвать токен.
