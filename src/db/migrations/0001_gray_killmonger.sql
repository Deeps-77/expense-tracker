CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text DEFAULT 'bank' NOT NULL,
	`is_liability` integer DEFAULT false NOT NULL,
	`institution` text,
	`currency` text DEFAULT 'INR' NOT NULL,
	`opening_balance_minor` integer DEFAULT 0 NOT NULL,
	`credit_limit_minor` integer,
	`icon` text DEFAULT '🏦' NOT NULL,
	`color` text DEFAULT '#2563EB' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "accounts_type_valid" CHECK("accounts"."type" IN ('bank', 'cash', 'credit_card', 'wallet', 'investment', 'loan'))
);
--> statement-breakpoint
CREATE INDEX `accounts_sort_order_idx` ON `accounts` (`sort_order`);--> statement-breakpoint
INSERT INTO `accounts` (`id`, `name`, `type`, `is_liability`, `institution`, `currency`, `opening_balance_minor`, `credit_limit_minor`, `icon`, `color`, `sort_order`, `archived`, `created_at`, `updated_at`, `deleted_at`) VALUES ('acc_main', 'Main account', 'bank', 0, NULL, COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'currency'), (SELECT `currency` FROM `transactions` ORDER BY `created_at` DESC LIMIT 1), 'INR'), 0, NULL, '🏦', '#2563EB', 0, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL);--> statement-breakpoint
CREATE TABLE `budget_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`month` text NOT NULL,
	`account_id` text,
	`category_id` text,
	`scope_key` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`rollover` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "budget_limits_amount_positive" CHECK("budget_limits"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_limits_scope_idx` ON `budget_limits` (`scope_key`);--> statement-breakpoint
CREATE INDEX `budget_limits_month_idx` ON `budget_limits` (`month`);--> statement-breakpoint
INSERT INTO `budget_limits` (`id`, `month`, `account_id`, `category_id`, `scope_key`, `amount_minor`, `currency`, `rollover`, `created_at`, `updated_at`, `deleted_at`) SELECT 'bl_' || `month`, `month`, NULL, NULL, `month` || ':all:all', `amount_minor`, `currency`, 0, `created_at`, `updated_at`, `deleted_at` FROM `budgets` WHERE `deleted_at` IS NULL;--> statement-breakpoint
CREATE TABLE `goal_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`occurred_on` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`goal_id`) REFERENCES `savings_goals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `goal_contributions_goal_idx` ON `goal_contributions` (`goal_id`);--> statement-breakpoint
CREATE TABLE `savings_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`target_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`account_id` text,
	`target_date` text,
	`emoji` text DEFAULT '🎯' NOT NULL,
	`color` text DEFAULT '#0EA5E9' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `savings_goals_status_idx` ON `savings_goals` (`status`);--> statement-breakpoint
CREATE TABLE `statement_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`file_name` text NOT NULL,
	`format` text NOT NULL,
	`template_id` text,
	`page_count` integer,
	`row_count` integer DEFAULT 0 NOT NULL,
	`imported_count` integer DEFAULT 0 NOT NULL,
	`skipped_count` integer DEFAULT 0 NOT NULL,
	`diagnostics` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`template_id`) REFERENCES `statement_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `statement_imports_account_idx` ON `statement_imports` (`account_id`);--> statement-breakpoint
CREATE INDEX `statement_imports_created_idx` ON `statement_imports` (`created_at`);--> statement-breakpoint
CREATE TABLE `statement_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text,
	`name` text NOT NULL,
	`fingerprint` text NOT NULL,
	`mapping` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `statement_templates_account_idx` ON `statement_templates` (`account_id`);--> statement-breakpoint
CREATE INDEX `statement_templates_fingerprint_idx` ON `statement_templates` (`fingerprint`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text DEFAULT 'acc_main' NOT NULL,
	`type` text DEFAULT 'expense' NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`category_id` text,
	`transfer_account_id` text,
	`ref_number` text,
	`statement_import_id` text,
	`fingerprint` text,
	`status` text DEFAULT 'cleared' NOT NULL,
	`occurred_on` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transfer_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`statement_import_id`) REFERENCES `statement_imports`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "transactions_amount_positive" CHECK("__new_transactions"."amount_minor" > 0),
	CONSTRAINT "transactions_type_valid" CHECK("__new_transactions"."type" IN ('expense', 'income', 'transfer', 'investment', 'adjustment'))
);
--> statement-breakpoint
INSERT INTO `__new_transactions`("id", "account_id", "type", "amount_minor", "currency", "category_id", "transfer_account_id", "ref_number", "statement_import_id", "fingerprint", "status", "occurred_on", "note", "created_at", "updated_at", "deleted_at") SELECT "id", 'acc_main', "type", "amount_minor", "currency", "category_id", NULL, NULL, NULL, NULL, 'cleared', "occurred_on", "note", "created_at", "updated_at", "deleted_at" FROM `transactions`;--> statement-breakpoint
DROP TABLE `transactions`;--> statement-breakpoint
ALTER TABLE `__new_transactions` RENAME TO `transactions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `transactions_occurred_on_idx` ON `transactions` (`occurred_on`);--> statement-breakpoint
CREATE INDEX `transactions_account_idx` ON `transactions` (`account_id`);--> statement-breakpoint
CREATE INDEX `transactions_category_id_idx` ON `transactions` (`category_id`);--> statement-breakpoint
CREATE INDEX `transactions_transfer_account_idx` ON `transactions` (`transfer_account_id`);--> statement-breakpoint
CREATE INDEX `transactions_fingerprint_idx` ON `transactions` (`fingerprint`);