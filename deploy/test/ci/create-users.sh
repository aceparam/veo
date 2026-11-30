#!/bin/sh
# For the database of deploy/compose.ci.yaml only. Run once by the database
# image when the database is first made, as the image's own superuser.
#
# It leaves the database the way a managed one is handed over:
#
# - an administrator, `doadmin`, that is NOT a superuser. It may create users
#   and databases, and it owns the database `app`. That is all a managed
#   host gives its administrator, so the checks prove that
#   deploy/server/prepare-database works with no more than that;
# - the service's user, `app`, made the way the host's control panel makes
#   one: a user that may sign in, and nothing more. It owns no database and
#   no schema, and on Postgres 15 and later it may not create a table
#   anywhere. So the checks see what the server sees: the migrations fail
#   until prepare-database has given the two rights.
#
# The passwords are read from the environment by psql itself and reach the
# statements as values, never as text of a statement or of a command.
# (One command and nothing else, so that this file does the same whether the
# database image runs it or reads it into its own script.)
psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv administrator_password ADMINISTRATOR_PASSWORD
\getenv password SERVICE_USER_PASSWORD
CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB PASSWORD :'administrator_password';
ALTER DATABASE app OWNER TO doadmin;
CREATE ROLE app LOGIN PASSWORD :'password';
SQL
