use laravel::model::{Faker, HasMany, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::Comment;

pub const CATEGORIES: [&str; 4] = ["frontend", "backend", "dx", "community"];

#[model]
pub struct Idea {
    pub id: i64,
    pub title: String,
    pub body: String,
    pub category: String,
    #[default]
    pub votes: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
    #[has_many]
    pub comments: HasMany<Comment>,
}

#[factory(Idea)]
pub struct IdeaFactory;

impl IdeaFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Idea> {
        create!(Idea {
            title: fake.sentence(),
            body: fake.paragraphs(2),
            category: *fake.pick(&CATEGORIES),
            votes: fake.number(0..=80i64),
        })
    }
}
