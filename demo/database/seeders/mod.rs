use laravel::db::seeder;

use crate::models::{Comment, Idea};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    Idea::factory()
        .count(60)
        .has(Idea::comments, Comment::factory().count(4))
        .create()
        .await?;

    Ok(())
}
