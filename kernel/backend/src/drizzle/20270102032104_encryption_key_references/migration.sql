ALTER TABLE "assistant_provider" ADD COLUMN "api_key_key_id" text GENERATED ALWAYS AS (encrypted_api_key->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "import_run" ADD COLUMN "prepared_release_key_id" text GENERATED ALWAYS AS (prepared_release->'state'->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD COLUMN "code_key_id" text GENERATED ALWAYS AS (code->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD COLUMN "access_token_key_id" text GENERATED ALWAYS AS (access_token->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD COLUMN "code_verifier_key_id" text GENERATED ALWAYS AS (code_verifier->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD COLUMN "refresh_token_key_id" text GENERATED ALWAYS AS (refresh_token->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "shared_link" ADD COLUMN "secret_key_id" text GENERATED ALWAYS AS (secret->>'keyId') STORED;--> statement-breakpoint
ALTER TABLE "plugin_config_encryption_key" ADD CONSTRAINT "plugin_config_encryption_key_id_key" UNIQUE("id");--> statement-breakpoint
ALTER TABLE "assistant_provider" ADD CONSTRAINT "assistant_provider_BwrU9H97kgU8_fkey" FOREIGN KEY ("api_key_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "import_run" ADD CONSTRAINT "import_run_RR6PMIlRRg52_fkey" FOREIGN KEY ("prepared_release_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD CONSTRAINT "oauth_connection_XDlWWu8jfiyN_fkey" FOREIGN KEY ("code_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD CONSTRAINT "oauth_connection_D2mjCuOF2lzq_fkey" FOREIGN KEY ("access_token_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD CONSTRAINT "oauth_connection_h3xOIk9qm84s_fkey" FOREIGN KEY ("code_verifier_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "oauth_connection" ADD CONSTRAINT "oauth_connection_RNZLk0fsgjLz_fkey" FOREIGN KEY ("refresh_token_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "plugin_config_revision" ADD CONSTRAINT "plugin_config_revision_0gVJn3tanr4D_fkey" FOREIGN KEY ("encryption_key_id") REFERENCES "plugin_config_encryption_key"("id");--> statement-breakpoint
ALTER TABLE "shared_link" ADD CONSTRAINT "shared_link_secret_key_id_plugin_config_encryption_key_id_fkey" FOREIGN KEY ("secret_key_id") REFERENCES "plugin_config_encryption_key"("id");