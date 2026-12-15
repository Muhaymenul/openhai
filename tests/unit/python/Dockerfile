FROM openhai15/engine:release
USER root
COPY requirements-test.txt ./
RUN python -m pip install --disable-pip-version-check --no-cache-dir -r requirements-test.txt && python -m pip check
USER 10001:10001
CMD ["python", "-m", "pytest", "-q", "-p", "no:cacheprovider", "-o", "asyncio_mode=auto", "/tests/unit/python", "/tests/integration/python"]
