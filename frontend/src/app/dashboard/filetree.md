# File Tree: jobpilot

**Generated:** 11/28/2026, 11:51:21 AM
**Root Path:** `c:\Project\jobpilot`

```
├── 📁 backend
│   ├── 📁 scripts
│   ├── 📁 src
│   │   ├── 📁 config
│   │   │   ├── 📄 cloudinary.js
│   │   │   ├── 📄 constants.js
│   │   │   ├── 📄 database.js
│   │   │   ├── 📄 env.js
│   │   │   ├── 📄 gmail.js
│   │   │   └── 📄 passport.js
│   │   ├── 📁 controllers
│   │   │   ├── 📄 applications.controller.js
│   │   │   ├── 📄 auth.controller.js
│   │   │   ├── 📄 cvs.controller.js
│   │   │   ├── 📄 email.controller.js
│   │   │   ├── 📄 gmail.controller.js
│   │   │   ├── 📄 sent-email.controller.js
│   │   │   └── 📄 templates.controller.js
│   │   ├── 📁 jobs
│   │   ├── 📁 middleware
│   │   │   ├── 📄 auth.js
│   │   │   ├── 📄 errorHandler.js
│   │   │   └── 📄 upload.js
│   │   ├── 📁 models
│   │   │   ├── 📄 Application.js
│   │   │   ├── 📄 CV.js
│   │   │   ├── 📄 EmailJob.js
│   │   │   ├── 📄 EmailTemplate.js
│   │   │   ├── 📄 SentEmail.js
│   │   │   ├── 📄 User.js
│   │   │   ├── 📄 UserSettings.js
│   │   │   └── 📄 index.js
│   │   ├── 📁 routes
│   │   │   ├── 📄 analytics.routes.js
│   │   │   ├── 📄 applications.routes.js
│   │   │   ├── 📄 auth.routes.js
│   │   │   ├── 📄 cvs.routes.js
│   │   │   ├── 📄 email-batches.routes.js
│   │   │   ├── 📄 email-preview.routes.js
│   │   │   ├── 📄 gmail.routes.js
│   │   │   ├── 📄 health.routes.js
│   │   │   ├── 📄 sent-emails.routes.js
│   │   │   ├── 📄 templates.routes.js
│   │   │   └── 📄 user-settings.routes.js
│   │   ├── 📁 services
│   │   │   ├── 📄 application.service.js
│   │   │   ├── 📄 auth.service.js
│   │   │   ├── 📄 cv.service.js
│   │   │   ├── 📄 email.service.js
│   │   │   ├── 📄 email.worker.js
│   │   │   ├── 📄 gmail.service.js
│   │   │   ├── 📄 sent-email.service.js
│   │   │   └── 📄 template.service.js
│   │   ├── 📁 utils
│   │   │   ├── 📄 apiError.js
│   │   │   ├── 📄 asyncHandler.js
│   │   │   ├── 📄 cookies.js
│   │   │   ├── 📄 encryption.js
│   │   │   └── 📄 jwt.js
│   │   ├── 📁 validators
│   │   │   ├── 📄 applications.validator.js
│   │   │   ├── 📄 cvs.validator.js
│   │   │   ├── 📄 email.validator.js
│   │   │   ├── 📄 sent-email.validator.js
│   │   │   ├── 📄 templates.validator.js
│   │   │   └── 📄 validate.js
│   │   ├── 📄 app.js
│   │   └── 📄 server.js
│   ├── 📁 tests
│   │   ├── 📄 analytics.routes.test.js
│   │   ├── 📄 app.proxy.test.js
│   │   ├── 📄 applications.test.js
│   │   ├── 📄 auth-origin.test.js
│   │   ├── 📄 auth.test.js
│   │   ├── 📄 cookies.test.js
│   │   ├── 📄 cors.test.js
│   │   ├── 📄 cv.service.test.js
│   │   ├── 📄 cvs.test.js
│   │   ├── 📄 email.routes.test.js
│   │   ├── 📄 email.service.test.js
│   │   ├── 📄 email.worker.test.js
│   │   ├── 📄 env.test.js
│   │   ├── 📄 gmail.config.test.js
│   │   ├── 📄 gmail.routes.test.js
│   │   ├── 📄 gmail.service.test.js
│   │   ├── 📄 health.test.js
│   │   ├── 📄 models.test.js
│   │   ├── 📄 template.service.test.js
│   │   └── 📄 templates.test.js
│   ├── ⚙️ .gitignore
│   ├── ⚙️ .prettierrc.json
│   ├── 📄 eslint.config.js
│   ├── 📄 jest.config.js
│   ├── ⚙️ package-lock.json
│   └── ⚙️ package.json
├── 📁 frontend
│   ├── 📁 public
│   │   ├── 🖼️ file.svg
│   │   ├── 🖼️ globe.svg
│   │   ├── 🖼️ next.svg
│   │   ├── 🖼️ vercel.svg
│   │   └── 🖼️ window.svg
│   ├── 📁 src
│   │   ├── 📁 app
│   │   │   ├── 📁 analytics
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 applications
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 cv-management
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 dashboard
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 email-composer
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 email-templates
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 gmail
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 login
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 profile
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 sent-history
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📁 settings
│   │   │   │   └── 📄 page.js
│   │   │   ├── 📄 favicon.ico
│   │   │   ├── 🎨 globals.css
│   │   │   ├── 📄 layout.js
│   │   │   ├── 📄 page.js
│   │   │   └── 📄 providers.js
│   │   ├── 📁 components
│   │   │   ├── 📁 ui
│   │   │   │   ├── 📄 empty-state.js
│   │   │   │   ├── 📄 error-state.js
│   │   │   │   ├── 📄 form-field.js
│   │   │   │   ├── 📄 loading-state.js
│   │   │   │   ├── 📄 modal.js
│   │   │   │   ├── 📄 page-header.js
│   │   │   │   ├── 📄 status-badge.js
│   │   │   │   └── 📄 summary-card.js
│   │   │   ├── 📄 coming-soon-page.js
│   │   │   └── 📄 dashboard-shell.js
│   │   ├── 📁 context
│   │   │   └── 📄 app-context.js
│   │   ├── 📁 hooks
│   │   ├── 📁 services
│   │   │   ├── 📄 api.js
│   │   │   ├── 📄 applications.js
│   │   │   ├── 📄 auth.js
│   │   │   ├── 📄 cvs.js
│   │   │   ├── 📄 dashboard.js
│   │   │   ├── 📄 email.js
│   │   │   ├── 📄 gmail.js
│   │   │   ├── 📄 sent-emails.js
│   │   │   ├── 📄 settings.js
│   │   │   └── 📄 templates.js
│   │   ├── 📁 styles
│   │   └── 📁 utils
│   │       ├── 📄 cn.js
│   │       └── 📄 constants.js
│   ├── ⚙️ .gitignore
│   ├── ⚙️ .prettierrc.json
│   ├── 📝 AGENTS.md
│   ├── 📝 README.md
│   ├── ⚙️ components.json
│   ├── 📄 eslint.config.mjs
│   ├── ⚙️ jsconfig.json
│   ├── 📄 next.config.mjs
│   ├── ⚙️ package-lock.json
│   └── ⚙️ package.json
├── 📁 postman
│   └── ⚙️ JobPilot.postman_collection.json
├── ⚙️ .gitignore
├── 📝 README.md
└── ⚙️ package.json
```

---
*Generated by FileTree Pro Extension*