use laravel::inertia;
use laravel::model::create;
use laravel::prelude::*;

use crate::models::{Comment, Idea};

#[laravel::input(fills = Comment)]
#[validate(anyone)]
pub struct CommentInput {
    #[validate(required, max_length(60))]
    pub author: String,
    #[validate(required, min_length(3), max_length(1000))]
    pub body: String,
}

pub async fn store(idea: Idea, Valid(input): Valid<CommentInput>) -> laravel::Result<Redirect> {
    create!(idea.comments() { ..input }).await?;
    inertia::flash("toast", "Comment added.")?;

    Ok(Redirect::back())
}
