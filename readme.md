# URL Chat

URL Chat is a Google Chrome extension that enables people on a web page to engage in real-time conversations. Each URL is a separate room.

[Chrome Web Store](https://chrome.google.com/webstore/detail/url-chat/eaigekfdkfcepdmcincfoieinhjhdlma)

## Local admin dashboard

The optional dashboard runs separately from chat. Use Node.js 22 or newer and set
`MONGODB_USER` and `MONGODB_PASSWORD` for the local `urlChat` database.
Use a dedicated account with read access to `chatRooms` and `users`.
Set `DASHBOARD_PASSWORD` in the environment to a random password of at least
16 characters. Keep credentials out of Git.

```sh
cd server
npm install
npm test
npm run dashboard
```

Open http://127.0.0.1:3100 and sign in as `admin`. Keep the listener on loopback.
For remote access use an SSH tunnel. The dashboard uses HTTP Basic authentication
and the browser may retain credentials until you close the browser session.

To skip browser sign-in on a trusted PC, set `DASHBOARD_NO_LOGIN=true` instead
and unset `DASHBOARD_PASSWORD`. The dashboard refuses to start if a password
is set while sign-in is disabled. Any local user or process can then read the
messages. Keep the dashboard private and do not proxy or forward its HTTP port.
Use the literal address `127.0.0.1` in the browser. MongoDB still requires its
own credentials. For example, with an SSH tunnel forwarding local port 37117
to the VM's loopback port 27017, run this in PowerShell from `server` after
setting the MongoDB environment variables.

```powershell
Remove-Item Env:DASHBOARD_PASSWORD -ErrorAction SilentlyContinue
$env:DASHBOARD_NO_LOGIN = 'true'
$env:DASHBOARD_MONGO_PORT = '37117'
$env:DASHBOARD_PORT = '3101'
$env:DASHBOARD_SHOW_PATHS = 'true'
npm run dashboard
```

Open http://127.0.0.1:3101 for this configuration.

Messages, room rankings and user counts cover the latest 500 stored messages.
Search and local date filters apply within that window. Click a room URL to open
the displayed address in a new tab. Select a room ID or user to see its messages.
User names reflect the current profile and sender IDs are
client-supplied. Use Refresh to fetch new activity.

The dashboard API shows HTTP(S) origins and database room IDs by default.
Set `DASHBOARD_SHOW_PATHS=true` to include paths. URL credentials, queries
and fragments are omitted in both modes.
This applies only to room labels. Messages and names are displayed as written.
Existing records and chat room membership are unchanged.
