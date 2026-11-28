 <p align="center">
  <img src="https://img.shields.io/badge/Telegram%20Bot-26A5E4?style=for-the-badge&logo=telegram&logoColor=white">
  <img src="https://img.shields.io/badge/Cloudflare%20Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black">
  <img src="https://img.shields.io/badge/Cloudflare%20D1-Database-F38020?style=for-the-badge&logo=cloudflare&logoColor=white">
</p>

<h1 align="center">🐾 Poolito — Personal Finance Assistant</h1>

<p align="center">
  A simple and friendly Telegram bot for tracking personal finances, managing income and expenses, and keeping your money organized.
</p>

<p align="center">
  یک دستیار مالی شخصی در تلگرام برای مدیریت درآمد، هزینه‌ها و کنترل ساده‌تر پول.
</p>

---

## Overview | معرفی

**Poolito** is a Telegram-based personal finance assistant designed to make money management simple, accessible, and intuitive.

Instead of complicated financial dashboards, Poolito provides a conversational interface where users can record transactions, track their balance, and review their financial activity directly inside Telegram.

پولیتو با هدف ساده‌کردن مدیریت مالی شخصی ساخته شده؛ بدون اپلیکیشن‌های پیچیده، فقط با استفاده از تلگرام می‌توان درآمد، هزینه‌ها و وضعیت مالی را مدیریت کرد.
<p align="center">
  <a href="https://t.me/Poolito_Bot">
    <img src="https://img.shields.io/badge/Try%20Poolito-Open%20on%20Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white">
  </a>
</p>
---

## Features | قابلیت‌ها

| Feature | Description |
|---|---|
| 💸 **Expense Tracking** | Record and categorize daily expenses |
| 💰 **Income Tracking** | Track income and incoming money |
| 📊 **Daily Reports** | Review daily financial activity |
| 📅 **Monthly Reports** | Analyze monthly income and expenses |
| 🗂️ **Expense Categories** | Organize transactions into categories |
| ⚖️ **Balance Tracking** | Keep track of your current balance |
| 🤖 **Telegram Interface** | Manage finances through a conversational bot |
| 🔔 **Daily Reports** | Scheduled financial summaries |

---

## Tech Stack | تکنولوژی‌ها

| Technology | Purpose |
|---|---|
| **JavaScript** | Application logic |
| **Cloudflare Workers** | Serverless runtime and hosting |
| **Cloudflare D1** | SQL database powered by SQLite |
| **Telegram Bot API** | Messaging, commands, and interactive buttons |
| **Webhook** | Real-time communication between Telegram and the bot |
| **Wrangler** | Cloudflare development and deployment CLI |

---

## Architecture | معماری

Poolito uses a serverless architecture powered by Cloudflare Workers.

- Telegram sends incoming updates to the bot webhook.
- Cloudflare Workers processes messages and callback queries.
- Cloudflare D1 stores user data and financial transactions.
- The bot responds directly through the Telegram Bot API.

This architecture allows Poolito to run without managing a traditional server.

---

## Infrastructure | زیرساخت

| Service | Usage |
|---|---|
| **Cloudflare Workers** | Hosting and serverless execution |
| **Cloudflare D1** | Persistent database storage |
| **Telegram** | User interface and communication |
| **Cloudflare** | Infrastructure and deployment platform |

> Poolito uses Cloudflare's serverless infrastructure, allowing it to operate without a dedicated VPS or traditional server.

> پولیتو از زیرساخت رایگان Cloudflare استفاده می‌کند و بدون نیاز به تهیه و مدیریت سرور شخصی اجرا می‌شود.

---

## Project Status | وضعیت پروژه

🟢 Active Development

Poolito is currently under development. New features, usability improvements, and financial management capabilities are planned for upcoming versions.

---

## Roadmap | برنامه توسعه

- [ ] Savings Pots & Financial Goals
- [ ] Persian / English Language Selection
- [ ] Multi-Currency Support
- [ ] Simplified User Interface
- [ ] Quick Transaction Entry
- [ ] Available Balance & Total Savings Overview
- [ ] Edit & Delete Transactions
- [ ] Enhanced Financial Reports

---

## Developer | توسعه‌دهنده

**Fatemeh Jalali**

[![GitHub](https://img.shields.io/badge/GitHub-fatemeh--jli-blue?logo=github)](https://github.com/fatemeh-jli)

---

<p align="center">
  Made with ☕ and 🐾
</p>

<p align="center">
  ⭐ If you find Poolito useful, consider giving it a star!
</p>
