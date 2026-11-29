#!/bin/sh
# For the database of deploy/compose.ci.yaml only. Run once by the database
# image when the database is first made, as its administrator.
#
# It makes the service's user the way a managed database's control panel
# does: a user that may sign in, and nothing more. It owns no database and no
# schema, and on Postgres 15 and later it may not create a table anywhere. So
# the checks see what the server sees: the migrations fail until
# deploy/server/prepare-database has given the two rights.
#
# The password is read from the environment by psql itself and reaches the
# statement as a value, never as text of the statement or of a command.
# (One command and nothing else, so that this file does the same whether the
# database image runs it or reads it into its own script.)
psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv password SERVICE_USER_PASSWORD
CREATE ROLE app LOGIN PASSWORD :'password';
SQL
