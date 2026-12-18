const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const env = process.env;

const pool = new Pool({
  host: env.DB_HOST || 'localhost',
  port: Number(env.DB_PORT || 5432),
  database: env.DB_NAME || 'medreminder',
  user: env.DB_USER || 'postgres',
  password: env.DB_PASSWORD || 'postgres',
});

const sqlFiles = [
  path.join(__dirname, '..', 'sql', '20261111_add_platform_settings.sql'),
  path.join(__dirname, '..', 'sql', '20261110_add_voice_patient_verification_codes.sql'),
  path.join(__dirname, '..', 'sql', '20261019_add_appointment_holds.sql'),
  path.join(__dirname, '..', 'sql', '20261018_add_voice_intake.sql'),
  path.join(__dirname, '..', 'sql', '20261018_fix_voice_intake_constraints.sql'),
  path.join(__dirname, '..', 'sql', '20260429_add_patient_medical_record_fields.sql'),
  path.join(__dirname, '..', 'sql', '20260428_add_sms_test_fields.sql'),
  path.join(__dirname, '..', 'sql', '20260428_create_sms_history.sql'),
  path.join(__dirname, '..', 'sql', '20260428_add_sms_history_appointment_id.sql'),
  path.join(__dirname, '..', 'sql', '20260428_add_sms_history_medical_context.sql'),
  path.join(__dirname, '..', 'sql', '20260428_add_sms_template_fields.sql'),
];

(async () => {
  try {
    for (const file of sqlFiles) {
      console.log('Running', file);
      const sql = fs.readFileSync(file, 'utf8');
      await pool.query(sql);
      console.log('Applied', path.basename(file));
    }

    console.log('All migrations applied');
  } catch (err) {
    console.error('Migration error:', err && err.message ? err.message : err);
    process.exit(1);
  } finally {
    await pool.end();
  }
})();
