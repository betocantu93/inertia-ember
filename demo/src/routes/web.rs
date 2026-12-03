use laravel::http::middleware::PreventRequestForgery;
use laravel::prelude::*;

use crate::http::handlers::{comments, dashboard, ideas, welcome};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);

    route.get("/ideas", ideas::index);
    route.get("/ideas/new", ideas::create);
    route.post("/ideas", ideas::store);
    route.get("/ideas/{idea}", ideas::show);
    route.get("/ideas/{idea}/edit", ideas::edit);
    route.put("/ideas/{idea}", ideas::update);
    route.delete("/ideas/{idea}", ideas::destroy);
    route.post("/ideas/{idea}/vote", ideas::vote);
    route.post("/ideas/{idea}/comments", comments::store);

    route.get("/dashboard", dashboard::show);
    route.post("/dashboard/simulate", dashboard::simulate);

    route
        .fallback(async || laravel::abort(404))
        .without_middleware::<PreventRequestForgery>();
}
