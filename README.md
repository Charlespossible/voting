# OCS 99set voting system

A small secret-ballot app for groups electing their executives. The admin sets up the ballot and sends each member a private link. Members vote once from their phone, and results appear to everyone when voting closes.

React, Vite, TypeScript and Tailwind on the front; Express and PostgreSQL at the back; one Node app in production.

## Run it locally

You need Node 18 or later and PostgreSQL 12 or later.

```bash
npm install
npm run setup             # first run creates .env
```

Put your PostgreSQL password in `.env` as `DB_PASSWORD`, then:

```bash
npm run setup             # creates the database and tables
npm run admin -- charles  # creates an admin; asks for a password
npm run dev
```

- Admin: http://localhost:5610/admin
- Voters: http://localhost:5610

To try the voter screens, run `npm run demo`. It loads a demo election with codes `DEMO-0001` to `DEMO-0005`, and a closed one with code `DEMO-DONE`. Run it again to reset them. Use it only on your own computer, since anyone could guess the codes.

Run `npm run admin -- <username>` again to reset a password. `npm test` runs the API tests against a separate `<DB_NAME>_test` database, which it creates and clears itself.

## Run an election

1. Create the election and add positions and candidates. A position with one candidate becomes a Yes/No vote.
2. Paste in the members, one per line: `Amina Bello, 0803 000 0000`.
3. Create codes and send the links. Every admin sees the same codes and who has sent each one, until the member votes or voting closes. If you download the CSV, delete it afterwards: anyone holding it can vote for the people in it.
4. Lock the ballot. Voting opens and closes by itself at the times you set.
5. To add someone late, use **Add members** on the Members tab at any time before voting closes. They get a code straight away. Members cannot be removed once voting opens.

Create the real codes on the live site, because links use the address you are visiting.

## Deploy to Render and Neon (free)

1. Create a project on Neon, in the Frankfurt region if offered, and copy its connection string.
2. Put it in your local `.env` as `DATABASE_URL`, then run `npm run setup` and `npm run admin -- <username>`.
3. Push this project to a private GitHub repository. `.env` is ignored, so your passwords stay on your computer.
4. On Render, choose **New > Blueprint**, pick the repository, and paste the connection string when asked for `DATABASE_URL`. `render.yaml` supplies the other settings.

The free site sleeps after 15 minutes without visitors, and the next visit takes about a minute. Keep it awake on voting day with an uptime monitor.

The live site has its own `APP_SECRET`, so create voting codes there, not on your computer. Demo codes made locally will not work on it.

## Deploy to cPanel

1. In cPanel, open **PostgreSQL Databases**, create a database and user, and add the user to the database. If your host does not offer PostgreSQL 12 or later, create a database on a hosted service such as Neon or Supabase and use its connection string as `DATABASE_URL`.
2. Run `npm run build` on your computer.
3. Upload everything except `node_modules` and `.env`. Include `dist`.
4. In **Setup Node.js App**, choose Node 18 or later and production mode, and set the startup file to `app.js`.
5. On the server, copy `.env.example` to `.env`. Fill in the database details, set `TRUST_PROXY=1`, and set `APP_SECRET` to the output of:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
6. In the terminal, run the activation command cPanel shows you, then:
   ```bash
   npm install --omit=dev
   npm run setup:prod
   npm run admin:prod -- charles
   ```
7. Restart the app and turn on HTTPS for the domain.

Do not change `APP_SECRET` once codes are out. It would invalidate all of them.

## How votes are protected

- **One vote each.** Marking a member as voted and saving their ballot is one database transaction, and only one request can ever mark them.
- **Secret ballot.** Individual ballots are never stored. Each one is added to running totals in the `tallies` table, and every total in the election is rewritten each time, so Postgres's internal row stamps do not show which options were chosen.
- **Checked totals.** Results are only shown if the votes for every position add up to the number of people who voted.
- **Hidden results.** The server refuses to count until voting closes, for the admin too.
- **Codes are stored encrypted.** Reading one needs both the database and `APP_SECRET`, or an admin login. It is erased once the member votes.
- **Locked ballot.** Positions and candidates cannot change once voting opens, and members can be added but not removed. The number added after locking is shown with the results. Admin actions are listed under Activity.

### What it cannot protect against

- **Any admin** can see unused codes, and could vote as someone else without leaving a trace. A member who finds their code already used should speak up at once. The number of codes replaced after locking is shown with the results.
- **Anyone with direct access to the server or database** could alter the totals, or work out who voted how by watching them change during voting or reading Postgres's write-ahead log.
- **Very small or unanimous votes** can reveal choices by themselves. If everyone picked the same person, everyone knows how everyone voted.
