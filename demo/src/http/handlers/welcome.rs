use laravel::inertia::{self, Page, props};

use crate::models::{Comment, Idea};

pub async fn show() -> laravel::Result<Page> {
    let ideas = Idea::query().count().await?;
    let comments = Comment::query().count().await?;

    Ok(inertia::render("Welcome", props! { ideas, comments }))
}
