//! JSON endpoints the pages call with `useHttp`, outside of Inertia visits.

use laravel::model::create;
use laravel::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};

use crate::models::{Idea, Subscriber};

#[laravel::query]
pub struct SimilarQuery {
    #[validate(max_length(120))]
    title: Option<String>,
}

#[derive(Serialize)]
pub struct Match {
    id: i64,
    title: String,
    votes: i64,
}

/// Ideas whose title shares a word with the one being typed, so the author can vote instead of repeating it.
pub async fn similar(Query(query): Query<SimilarQuery>) -> laravel::Result<Json<Vec<Match>>> {
    let words: Vec<String> = query
        .title
        .unwrap_or_default()
        .split_whitespace()
        .filter(|word| word.chars().count() >= 4)
        .map(str::to_lowercase)
        .take(6)
        .collect();

    if words.is_empty() {
        return Ok(Json(Vec::new()));
    }

    let mut ideas = Vec::new();

    for word in &words {
        for idea in Idea::query()
            .filter(Idea::title.contains(word))
            .order_by(Idea::votes.desc())
            .limit(5)
            .get()
            .await?
        {
            if !ideas.iter().any(|known: &Match| known.id == idea.id) {
                ideas.push(Match {
                    id: idea.id,
                    title: idea.title,
                    votes: idea.votes,
                });
            }
        }
    }

    ideas.sort_by_key(|idea| std::cmp::Reverse(idea.votes));
    ideas.truncate(5);

    Ok(Json(ideas))
}

#[laravel::input]
#[validate(anyone)]
pub struct Subscribe {
    #[transform(lowercase)]
    #[validate(required, email, max_length(255), unique(Subscriber::email))]
    email: String,
}

pub async fn subscribe(Valid(input): Valid<Subscribe>) -> laravel::Result<Json<Value>> {
    let subscriber = create!(Subscriber { email: input.email }).await?;
    let count = Subscriber::query().count().await?;

    Ok(Json(json!({
        "message": format!("Subscribed {}.", subscriber.email),
        "subscribers": count,
    })))
}
