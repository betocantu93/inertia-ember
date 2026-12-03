use laravel::broadcast::Channel;
use laravel::head::{self, Head};
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde::Serialize;

use crate::events::IdeaVoted;
use crate::models::{Comment, Idea};

#[derive(Serialize)]
pub struct Stats {
    ideas: u64,
    comments: u64,
    votes: i64,
    top: Vec<Idea>,
    #[serde(rename = "serverTime")]
    server_time: String,
}

async fn stats() -> laravel::Result<Stats> {
    Ok(Stats {
        ideas: Idea::query().count().await?,
        comments: Comment::query().count().await?,
        votes: Idea::query().sum(Idea::votes).await?.unwrap_or(0),
        top: Idea::query()
            .order_by(Idea::votes.desc())
            .order_by(Idea::id.desc())
            .limit(5)
            .get()
            .await?,
        server_time: laravel::now().timestamp().to_string(),
    })
}

/// The page polls `only: ['stats']` every two seconds, so `stats` is lazy: a partial reload that doesn't
/// ask for it never runs the queries. It's also live: a vote anywhere refreshes it at once, poll or not.
///
/// Laravel renders the page's `<title>` on the server, so crawlers read "Live"; the `<Head>` on the page
/// turns it into the vote count once the browser takes over.
pub async fn show() -> laravel::Result<Page> {
    head::merge(Head::new().title("Live"));

    Ok(inertia::render(
        "Dashboard",
        props! {
            stats => inertia::lazy(async || stats().await)
                .live(inertia::on_channel::<IdeaVoted>(Channel::public("ideas")?)),
        },
    ))
}

/// Spreads 10 votes over random ideas, so the live numbers move without a second browser.
pub async fn simulate() -> laravel::Result<Redirect> {
    let ideas = Idea::all().await?;

    let mut seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos() as u64)
        .unwrap_or(7);

    if !ideas.is_empty() {
        for _ in 0..10 {
            // A small linear congruential step is random enough to pick which ideas get the votes.
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let mut idea = ideas[(seed >> 33) as usize % ideas.len()].clone();
            update!(idea { votes += 1 }).await?;
            IdeaVoted { idea_id: idea.id }.dispatch().await?;
        }
    }

    Ok(Redirect::back())
}
