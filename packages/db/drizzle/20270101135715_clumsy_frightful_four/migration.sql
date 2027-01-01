CREATE SEQUENCE "comms"."dialog_revision" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1000000000 CACHE 1;--> statement-breakpoint
SELECT setval('comms.dialog_revision', greatest(1000000000, max(revision))) FROM comms.admin_state;--> statement-breakpoint
GRANT USAGE ON SEQUENCE comms.dialog_revision TO rondo_app;
