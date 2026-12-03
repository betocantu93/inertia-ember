use laravel::model::model;
use laravel::time::Timestamp;

/// Someone who asked for the weekly digest from the home page.
#[model]
pub struct Subscriber {
    pub id: i64,
    pub email: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
