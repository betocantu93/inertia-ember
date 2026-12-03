use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::Idea;

#[model]
pub struct Comment {
    pub id: i64,
    pub idea_id: i64,
    pub author: String,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
    #[belongs_to]
    pub idea: BelongsTo<Idea>,
}

#[factory(Comment)]
pub struct CommentFactory;

impl CommentFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Comment> {
        create!(Comment {
            idea: Idea::factory(),
            author: fake.name(),
            body: fake.paragraph(),
        })
    }
}
