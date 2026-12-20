-- Generated from backend/app/models.py for postgresql

CREATE TABLE organization (
	id SERIAL NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	sector VARCHAR(80) NOT NULL, 
	settings_json JSON NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (name)
);


CREATE TABLE system_state (
	key VARCHAR(80) NOT NULL, 
	value TEXT NOT NULL, 
	PRIMARY KEY (key)
);


CREATE TABLE user_account (
	id SERIAL NOT NULL, 
	username VARCHAR(80) NOT NULL, 
	password_hash VARCHAR(255) NOT NULL, 
	full_name VARCHAR(200) NOT NULL, 
	email VARCHAR(200) NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	is_superadmin BOOLEAN NOT NULL, 
	preferred_lang VARCHAR(5) NOT NULL, 
	last_login_at TIMESTAMP WITH TIME ZONE, 
	token_version INTEGER NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_user_account_username ON user_account (username);

CREATE TABLE audit_log (
	id SERIAL NOT NULL, 
	user_id INTEGER, 
	username VARCHAR(80) NOT NULL, 
	org_id INTEGER, 
	action VARCHAR(60) NOT NULL, 
	entity VARCHAR(60) NOT NULL, 
	entity_id VARCHAR(60) NOT NULL, 
	detail_json JSON NOT NULL, 
	ip VARCHAR(64) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES user_account (id) ON DELETE SET NULL, 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE
);

CREATE INDEX ix_audit_log_created_at ON audit_log (created_at);
CREATE INDEX ix_audit_log_org_id ON audit_log (org_id);
CREATE INDEX ix_audit_log_action ON audit_log (action);

CREATE TABLE dashboard_layout (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	role VARCHAR(20) NOT NULL, 
	user_id INTEGER, 
	layout_json JSON NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uk_layout_org_user UNIQUE (org_id, user_id), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(user_id) REFERENCES user_account (id) ON DELETE CASCADE
);

CREATE INDEX ix_dashboard_layout_org_id ON dashboard_layout (org_id);

CREATE TABLE dataset (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	description TEXT NOT NULL, 
	category VARCHAR(80) NOT NULL, 
	file_name VARCHAR(255) NOT NULL, 
	file_type VARCHAR(10) NOT NULL, 
	file_size INTEGER NOT NULL, 
	row_count INTEGER NOT NULL, 
	column_count INTEGER NOT NULL, 
	quality_score FLOAT NOT NULL, 
	quality_json JSON NOT NULL, 
	is_synthetic BOOLEAN NOT NULL, 
	version INTEGER NOT NULL, 
	uploaded_by INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uk_dataset_org_name UNIQUE (org_id, name), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(uploaded_by) REFERENCES user_account (id) ON DELETE SET NULL
);

CREATE INDEX ix_dataset_org_id ON dataset (org_id);

CREATE TABLE membership (
	id SERIAL NOT NULL, 
	user_id INTEGER NOT NULL, 
	org_id INTEGER NOT NULL, 
	role VARCHAR(20) NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uk_user_org UNIQUE (user_id, org_id), 
	FOREIGN KEY(user_id) REFERENCES user_account (id) ON DELETE CASCADE, 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE
);

CREATE INDEX ix_membership_org_id ON membership (org_id);
CREATE INDEX ix_membership_user_id ON membership (user_id);

CREATE TABLE role_permission (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	role VARCHAR(20) NOT NULL, 
	permission VARCHAR(60) NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uk_role_perm UNIQUE (org_id, role, permission), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE
);

CREATE INDEX ix_role_permission_org_id ON role_permission (org_id);

CREATE TABLE data_record (
	id SERIAL NOT NULL, 
	dataset_id INTEGER NOT NULL, 
	row_index INTEGER NOT NULL, 
	payload_json JSON NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(dataset_id) REFERENCES dataset (id) ON DELETE CASCADE
);

CREATE INDEX ix_record_dataset_row ON data_record (dataset_id, row_index);

CREATE TABLE dataset_column (
	id SERIAL NOT NULL, 
	dataset_id INTEGER NOT NULL, 
	position INTEGER NOT NULL, 
	name VARCHAR(255) NOT NULL, 
	dtype VARCHAR(20) NOT NULL, 
	missing_count INTEGER NOT NULL, 
	unique_count INTEGER NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(dataset_id) REFERENCES dataset (id) ON DELETE CASCADE
);

CREATE INDEX ix_dataset_column_dataset_id ON dataset_column (dataset_id);

CREATE TABLE import_log (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	dataset_id INTEGER, 
	dataset_name VARCHAR(200) NOT NULL, 
	file_name VARCHAR(255) NOT NULL, 
	file_size INTEGER NOT NULL, 
	status VARCHAR(20) NOT NULL, 
	rows INTEGER NOT NULL, 
	message TEXT NOT NULL, 
	duration_ms FLOAT NOT NULL, 
	user_id INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(dataset_id) REFERENCES dataset (id) ON DELETE SET NULL, 
	FOREIGN KEY(user_id) REFERENCES user_account (id) ON DELETE SET NULL
);

CREATE INDEX ix_import_log_org_id ON import_log (org_id);

CREATE TABLE kpi_definition (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	dataset_id INTEGER NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	description TEXT NOT NULL, 
	kpi_type VARCHAR(40) NOT NULL, 
	agg_func VARCHAR(10) NOT NULL, 
	field VARCHAR(255), 
	filters_json JSON NOT NULL, 
	group_field VARCHAR(255), 
	time_field VARCHAR(255), 
	target_value FLOAT, 
	threshold_value FLOAT, 
	direction VARCHAR(20) NOT NULL, 
	unit VARCHAR(30) NOT NULL, 
	created_by INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(dataset_id) REFERENCES dataset (id) ON DELETE CASCADE, 
	FOREIGN KEY(created_by) REFERENCES user_account (id) ON DELETE SET NULL
);

CREATE INDEX ix_kpi_definition_org_id ON kpi_definition (org_id);
CREATE INDEX ix_kpi_definition_dataset_id ON kpi_definition (dataset_id);

CREATE TABLE report_config (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	dataset_id INTEGER NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	description TEXT NOT NULL, 
	config_json JSON NOT NULL, 
	visibility VARCHAR(10) NOT NULL, 
	created_by INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(dataset_id) REFERENCES dataset (id) ON DELETE CASCADE, 
	FOREIGN KEY(created_by) REFERENCES user_account (id) ON DELETE SET NULL
);

CREATE INDEX ix_report_config_org_id ON report_config (org_id);

CREATE TABLE alert_rule (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	kpi_id INTEGER NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	comparator VARCHAR(4) NOT NULL, 
	threshold FLOAT NOT NULL, 
	severity VARCHAR(10) NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	last_value FLOAT, 
	last_checked_at TIMESTAMP WITH TIME ZONE, 
	created_by INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(kpi_id) REFERENCES kpi_definition (id) ON DELETE CASCADE, 
	FOREIGN KEY(created_by) REFERENCES user_account (id) ON DELETE SET NULL
);

CREATE INDEX ix_alert_rule_kpi_id ON alert_rule (kpi_id);
CREATE INDEX ix_alert_rule_org_id ON alert_rule (org_id);

CREATE TABLE alert_event (
	id SERIAL NOT NULL, 
	org_id INTEGER NOT NULL, 
	rule_id INTEGER NOT NULL, 
	kpi_id INTEGER NOT NULL, 
	value FLOAT NOT NULL, 
	threshold FLOAT NOT NULL, 
	comparator VARCHAR(4) NOT NULL, 
	severity VARCHAR(10) NOT NULL, 
	status VARCHAR(15) NOT NULL, 
	message TEXT NOT NULL, 
	triggered_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	resolved_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(org_id) REFERENCES organization (id) ON DELETE CASCADE, 
	FOREIGN KEY(rule_id) REFERENCES alert_rule (id) ON DELETE CASCADE, 
	FOREIGN KEY(kpi_id) REFERENCES kpi_definition (id) ON DELETE CASCADE
);

CREATE INDEX ix_alert_event_rule_id ON alert_event (rule_id);
CREATE INDEX ix_alert_event_org_id ON alert_event (org_id);

