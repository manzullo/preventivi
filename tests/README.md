# Test

Servono un Postgres e un database che abbia "test" nel nome: i test lo svuotano.
La posta è finta, non parte nessuna email.

```sh
createdb preventivi_test
export TEST_DATABASE_URL="postgresql://utente:password@localhost:5432/preventivi_test?schema=public"
DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy
npm test
```

`npm run test:giro` fa il giro completo nel browser (cliente, pannello,
professionista) su un sito locale già acceso. Va usato solo su una copia locale
con dati finti (`npm run seed && npm run fixture`): crea richieste e utenti.

```sh
E2E_URL=http://localhost:4450 CHROMIUM=/percorso/di/chromium npm run test:giro
```
