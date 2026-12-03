use laravel::axum::http::HeaderMap;
use laravel::broadcast::{self, Channel};
use laravel::head::{self, Head};
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::task;
use serde::Serialize;

use crate::events::IdeaVoted;
use crate::http::middleware::precognition;
use crate::models::{CATEGORIES, Comment, Idea};

#[laravel::query]
#[derive(Serialize)]
pub struct Filters {
    #[validate(max_length(100))]
    search: Option<String>,
    #[validate(one_of("frontend", "backend", "dx", "community"))]
    category: Option<String>,
}

#[laravel::input(fills = Idea)]
#[validate(anyone)]
pub struct IdeaInput {
    #[validate(required, min_length(4), max_length(120))]
    pub title: String,
    #[validate(required, min_length(10), max_length(2000))]
    pub body: String,
    #[validate(required, one_of("frontend", "backend", "dx", "community"))]
    pub category: String,
}

/// The list loads 12 ideas at a time as the visitor scrolls (`inertia::scroll_with`), filtered by the
/// query string, which the page changes with partial reloads.
pub async fn index(Query(filters): Query<Filters>) -> Page {
    let search = filters.search.clone().filter(|term| !term.trim().is_empty());
    let category = filters.category.clone();

    inertia::render(
        "Ideas/Index",
        props! {
            filters,
            categories => CATEGORIES,
            ideas => inertia::scroll_with(async move || {
                Idea::query()
                    .filter(search.as_ref().map(|term| Idea::title.contains(term) | Idea::body.contains(term)))
                    .filter(category.as_ref().map(|category| Idea::category.eq(category)))
                    .order_by(Idea::id.desc())
                    .paginate(12)
                    .await
                    .map(|page| page.with_query_string())
            }),
        },
    )
}

// #region show
/// `similar` is deferred: the page renders first and asks for it right after. `comments` is optional:
/// only sent when the page scrolls down to them. Both wait a little so the loading states show.
/// `idea` is live: when someone else votes, every open copy of the page reloads it.
pub async fn show(idea: Idea) -> laravel::Result<Page> {
    head::merge(Head::new().title(&idea.title));

    let idea_id = idea.id;
    let category = idea.category.clone();
    let comments_count = idea.comments().count().await?;

    Ok(inertia::render(
        "Ideas/Show",
        props! {
            idea => inertia::lazy(async move || Idea::find(idea_id).await)
                .live(inertia::on_channel::<IdeaVoted>(Channel::public(format!("ideas.{idea_id}"))?)),
            commentsCount => comments_count,
            similar => inertia::defer(async move || {
                task::sleep(1200.milliseconds()).await;

                Idea::query()
                    .filter(Idea::category.eq(&category) & Idea::id.ne(idea_id))
                    .order_by(Idea::votes.desc())
                    .limit(3)
                    .get()
                    .await
            }),
            comments => inertia::optional(async move || {
                task::sleep(700.milliseconds()).await;

                Comment::query()
                    .filter(Comment::idea_id.eq(idea_id))
                    .order_by(Comment::id.desc())
                    .get()
                    .await
            }),
        },
    ))
}
// #endregion show

pub async fn create() -> Page {
    head::merge(Head::new().title("New idea"));

    inertia::render("Ideas/Create", props! { categories => CATEGORIES })
}

/// With `Precognition: true` the input is only validated; nothing is saved.
pub async fn store(headers: HeaderMap, Valid(input): Valid<IdeaInput>) -> laravel::Result<Response> {
    if precognition::requested(&headers) {
        return Ok(precognition::passed());
    }

    let idea = create!(Idea { ..input }).await?;
    inertia::flash("toast", "Idea published.")?;

    Ok(Response::new(redirect!(show, &idea)))
}

pub async fn edit(idea: Idea) -> Page {
    head::merge(Head::new().title(format!("Edit · {}", idea.title)));

    inertia::render("Ideas/Edit", props! { idea, categories => CATEGORIES })
}

pub async fn update(mut idea: Idea, headers: HeaderMap, Valid(input): Valid<IdeaInput>) -> laravel::Result<Response> {
    if precognition::requested(&headers) {
        return Ok(precognition::passed());
    }

    update!(idea { ..input }).await?;
    inertia::flash("toast", "Changes saved.")?;

    Ok(Response::new(redirect!(show, &idea)))
}

pub async fn destroy(idea: Idea) -> laravel::Result<Redirect> {
    idea.delete().await?;
    inertia::flash("toast", "Idea deleted.")?;

    Ok(Redirect::to("/ideas"))
}

pub async fn vote(mut idea: Idea) -> laravel::Result<Redirect> {
    update!(idea { votes += 1 }).await?;
    // The tab that voted already reloads `idea`; tell the others.
    broadcast::event(IdeaVoted { idea_id: idea.id }).to_others().await?;

    Ok(Redirect::back())
}
