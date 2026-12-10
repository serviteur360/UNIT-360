CREATE UNIQUE INDEX idx_academy_one_active_payment_per_enrollment
ON academy_payments(enrollment_id)
WHERE status IN ('pending', 'submitted', 'verified');
