FROM public.ecr.aws/docker/library/python:3.12-slim@sha256:aa943ce411423c7582288f18707ff66eddcbaeb510502d747a72aeb34f30d159 AS dependencies
WORKDIR /services
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    PYTHONPATH=/services/backend:/services/core_engine
COPY backend/requirements.lock ./requirements.lock
RUN python -m pip install --disable-pip-version-check --no-cache-dir -r requirements.lock \
    && python -m pip check

FROM dependencies AS runtime
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
    && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /runtime/research && chown -R 10001:10001 /runtime
COPY backend/*.py ./backend/
COPY core_engine/ ./core_engine/
USER 10001:10001
EXPOSE 17437
CMD ["python", "backend/research_service.py", "--host", "0.0.0.0", "--port", "17437", "--data-dir", "/runtime/research", "--env-file", "/private/model.env"]
