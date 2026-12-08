# devfarelabs-bd

Sales service for BD managers and their associates.

It serves sample forms, customers, quotations, indents, TP orders, the BD dashboard, and BD notifications. Login, users, and roles stay in `userMicro-farelab`. This service checks the same login token and reads users by id. It does not create users or roles.

Routes, under `/api`:

- `/v1/sample`
- `/v1/customer`
- `/v1/quotation`
- `/v1/indent`
- `/v1/tpOrder`
- `/v1/dashboard`
- `/v1/notification`

Copy `.env.example` to `.env` and set `MONGODB_URI` to the same database the user service uses, plus the same `JWT_SECRET`.

```bash
npm install
npm run dev
```

The service listens on port 3003. Health check: `GET /health`.
